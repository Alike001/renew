import { describe, expect, it } from "vitest";
import { hmacHex, signatureHeader, verifySignature } from "../src/webhooks";

describe("webhook signatures", () => {
  it("matches a known HMAC-SHA256 vector", async () => {
    // RFC 4231 test case 2
    expect(await hmacHex("Jefe", "what do ya want for nothing?")).toBe("5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843");
  });
  it("verifies its own header and rejects tampering and replays", async () => {
    const body = JSON.stringify({ type: "charge.succeeded" });
    const h = await signatureHeader("whsec_x", body, 1000);
    expect(await verifySignature("whsec_x", body, h, 300, 1100)).toBe(true);
    expect(await verifySignature("whsec_x", body + " ", h, 300, 1100)).toBe(false);
    expect(await verifySignature("whsec_y", body, h, 300, 1100)).toBe(false);
    expect(await verifySignature("whsec_x", body, h, 300, 2000)).toBe(false);
  });
});
