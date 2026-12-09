import type { MDXComponents } from "mdx/types";
import Link from "next/link";
import type { ComponentProps } from "react";
import { Addresses, Callout, LivePlanSnippet, Steps } from "@/components/docs/Blocks";

const components: MDXComponents = {
  a: ({ href = "", ...props }: ComponentProps<"a">) =>
    href.startsWith("/") ? <Link href={href} {...props} /> : <a href={href} target="_blank" rel="noreferrer" {...props} />,
  pre: (props: ComponentProps<"pre">) => <pre className="code" {...props} />,
  table: (props: ComponentProps<"table">) => (
    <div className="table-wrap">
      <table className="table" {...props} />
    </div>
  ),
  Addresses,
  Callout,
  LivePlanSnippet,
  Steps,
};

export function useMDXComponents(): MDXComponents {
  return components;
}
