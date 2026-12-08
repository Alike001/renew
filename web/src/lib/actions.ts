"use client";

import {
  agentAccountAbi,
  cancelTypedData,
  erc20Abi,
  executeTypedData,
  mandateTypedData,
  permitTypedData,
  randomNonce,
  transferAuthorizationTypedData,
  type Mandate,
} from "@aevum-kit/aevum";
import { useCallback } from "react";
import { parseAbi, toHex, type Address, type Hex } from "viem";
import { useAccount, usePublicClient, useSignTypedData, useSwitchChain } from "wagmi";
import { api, useConfig, type Plan } from "./api";
import { chain } from "./env";

const nonceAbi = parseAbi(["function nonces(address) view returns (uint256)"]);

export interface Receipt {
  txHash: string;
  subId?: number | null;
}

/**
 * Everything a person does with Renew is a signature; the relayer pays the gas.
 * Each action makes sure the wallet is on Aevum first, because the signatures are bound to its chain id.
 */
export function useRenew() {
  const { address, chainId, isConnected } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const { signTypedDataAsync } = useSignTypedData();
  const client = usePublicClient({ chainId: chain.id });
  const { data: cfg } = useConfig();

  const ready = useCallback(async () => {
    if (!isConnected || !address) throw new Error("Connect your wallet first.");
    if (!cfg || !client) throw new Error("Still loading. Try again in a second.");
    if (chainId !== chain.id) await switchChainAsync({ chainId: chain.id });
    return { me: address, cfg, client };
  }, [address, cfg, chainId, client, isConnected, switchChainAsync]);

  const deadline = async () => {
    const b = await client!.getBlock();
    return b.timestamp + 900n;
  };

  /** Two signatures (mandate + permit), no gas. The permit adds this plan's commitment to what Renew may already collect. */
  const subscribe = useCallback(
    async (plan: Plan, periods: number): Promise<Receipt> => {
      const { me, cfg, client } = await ready();
      const dl = await deadline();
      const m: Mandate = {
        subscriber: me,
        planId: BigInt(plan.id),
        price: BigInt(plan.price),
        period: BigInt(plan.period),
        grace: BigInt(plan.grace),
        maxPeriods: BigInt(periods),
        nonce: randomNonce(),
        deadline: dl,
      };
      const mandateSig = await signTypedDataAsync({ account: me, ...mandateTypedData(chain.id, cfg.renew, m) });
      const [current, nonce] = await Promise.all([
        client.readContract({ address: cfg.token, abi: erc20Abi, functionName: "allowance", args: [me, cfg.renew] }),
        client.readContract({ address: cfg.token, abi: nonceAbi, functionName: "nonces", args: [me] }),
      ]);
      const value = current + m.price * m.maxPeriods;
      const signature = await signTypedDataAsync({ account: me, ...permitTypedData(chain.id, cfg.token, me, cfg.renew, value, nonce, dl) });
      return api<Receipt>("/v1/relay/subscribe", { body: { mandate: m, mandateSig, permit: { value, deadline: dl, signature } } });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready, signTypedDataAsync],
  );

  const cancel = useCallback(
    async (subId: number): Promise<Receipt> => {
      const { me, cfg } = await ready();
      const dl = await deadline();
      const sig = await signTypedDataAsync({ account: me, ...cancelTypedData(chain.id, cfg.renew, BigInt(subId), dl) });
      return api<Receipt>("/v1/relay/cancel", { body: { subId, deadline: dl, sig } });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready, signTypedDataAsync],
  );

  /** One signature sets Renew's allowance to zero: nothing can be collected from this wallet anymore. */
  const revokeAll = useCallback(async (): Promise<Receipt> => {
    const { me, cfg, client } = await ready();
    const dl = await deadline();
    const nonce = await client.readContract({ address: cfg.token, abi: nonceAbi, functionName: "nonces", args: [me] });
    const signature = await signTypedDataAsync({ account: me, ...permitTypedData(chain.id, cfg.token, me, cfg.renew, 0n, nonce, dl) });
    return api<Receipt>("/v1/relay/permit", { body: { owner: me, value: 0n, deadline: dl, signature } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, signTypedDataAsync]);

  /** Raise the allowance again (after a revoke, or to extend), without gas. */
  const approve = useCallback(
    async (value: bigint): Promise<Receipt> => {
      const { me, cfg, client } = await ready();
      const dl = await deadline();
      const nonce = await client.readContract({ address: cfg.token, abi: nonceAbi, functionName: "nonces", args: [me] });
      const signature = await signTypedDataAsync({ account: me, ...permitTypedData(chain.id, cfg.token, me, cfg.renew, value, nonce, dl) });
      return api<Receipt>("/v1/relay/permit", { body: { owner: me, value, deadline: dl, signature } });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready, signTypedDataAsync],
  );

  const payNow = useCallback(async (subId: number) => api<Receipt>("/v1/relay/charge", { body: { subId } }), []);

  /** Move tUSD8 into an agent account with one signature (EIP-3009), no gas. */
  const fundAgent = useCallback(
    async (account: Address, value: bigint): Promise<Receipt> => {
      const { me, cfg, client } = await ready();
      const b = await client.getBlock();
      const msg = { from: me, to: account, value, validAfter: 0n, validBefore: b.timestamp + 900n, nonce: toHex(crypto.getRandomValues(new Uint8Array(32))) as Hex };
      const signature = await signTypedDataAsync({ account: me, ...transferAuthorizationTypedData(chain.id, cfg.token, msg) });
      return api<Receipt>("/v1/relay/fund-agent", { body: { ...msg, signature } });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready, signTypedDataAsync],
  );

  /** The owner tells their agent account to do something (revoke the agent, withdraw…), by signature. */
  const ownerExecute = useCallback(
    async (account: Address, target: Address, data: Hex): Promise<Receipt> => {
      const { me, client } = await ready();
      const [nonce, b] = await Promise.all([
        client.readContract({ address: account, abi: agentAccountAbi, functionName: "executeNonce" }),
        client.getBlock(),
      ]);
      const dl = b.timestamp + 900n;
      const sig = await signTypedDataAsync({ account: me, ...executeTypedData(chain.id, account, { target, value: 0n, data, nonce, deadline: dl }) });
      return api<Receipt>("/v1/relay/execute", { body: { account, target, data, deadline: dl, sig } });
    },
    [ready, signTypedDataAsync],
  );

  return { address, isConnected, onChain: chainId === chain.id, subscribe, cancel, revokeAll, approve, payNow, fundAgent, ownerExecute, ready };
}
