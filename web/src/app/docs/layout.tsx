import type { Metadata } from "next";
import type { ReactNode } from "react";
import { DocsNav, DocsPager } from "@/components/docs/DocsNav";

export const metadata: Metadata = { title: "Docs" };

export default function DocsLayout({ children }: { children: ReactNode }) {
  return (
    <main className="shell docs">
      <aside>
        <DocsNav />
      </aside>
      <article className="prose">
        {children}
        <DocsPager />
      </article>
    </main>
  );
}
