import { useRef } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { parseCsv } from "@/domain/artifacts";
import { useI18n } from "@/i18n";

const ROWS = 200;

/** Prints only the document; the browser's print window offers "Save as PDF". A copy is printed
 * from the top of the page so the screen's own layout cannot clip or shift it. */
function print(source: HTMLElement) {
  const root = document.createElement("div");
  root.id = "print-root";
  root.append(source.cloneNode(true));
  const done = () => {
    root.remove();
    window.removeEventListener("afterprint", done);
  };
  document.getElementById("print-root")?.remove();
  document.body.append(root);
  window.addEventListener("afterprint", done);
  window.print();
}

/** Shows a document as it reads. Markup inside a document stays text, and nothing is loaded from
 * elsewhere: images are replaced by their description so opening a document reveals nothing. */
export function DocumentPreview({ mime, content }: { mime: string; content: string }) {
  const { t } = useI18n();
  const page = useRef<HTMLDivElement>(null);
  if (!content || (mime !== "text/markdown" && mime !== "text/csv")) return null;
  const rows = mime === "text/csv" ? parseCsv(content) : null;
  return (
    <details>
      <summary className="cursor-pointer">{t("Preview")}</summary>
      <button
        type="button"
        className="mt-2 rounded-md border px-3 py-1 text-sm"
        onClick={() => page.current && print(page.current)}
      >
        {t("Print or save as PDF")}
      </button>
      <div
        ref={page}
        className="mt-2 grid max-h-80 gap-2 overflow-auto rounded-md border p-3 [&_a]:underline [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:font-semibold [&_li]:ml-4 [&_li]:list-disc [&_ol>li]:list-decimal [&_pre]:overflow-x-auto [&_table]:border-collapse [&_td]:border [&_td]:px-2 [&_th]:border [&_th]:px-2"
        tabIndex={0}
      >
        {rows ? (
          <>
            <table>
              <thead>
                <tr>
                  {rows[0]?.map((cell, i) => (
                    <th key={i}>{cell}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(1, ROWS + 1).map((row, i) => (
                  <tr key={i}>
                    {row.map((cell, j) => (
                      <td key={j}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > ROWS + 1 && (
              <p>{t("Only the first {n} rows are shown.", { n: ROWS })}</p>
            )}
          </>
        ) : (
          <Markdown
            remarkPlugins={[remarkGfm]}
            components={{
              img: ({ alt }) => <span>[{alt}]</span>,
              a: ({ href, children }) => (
                <a href={href} target="_blank" rel="noopener noreferrer nofollow">
                  {children}
                </a>
              ),
            }}
          >
            {content}
          </Markdown>
        )}
      </div>
    </details>
  );
}
