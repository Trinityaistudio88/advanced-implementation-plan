/** Small, explicit bilingual vocabulary. No external embedding service or model calls.
 * Only normalized alphanumeric tokens become tsquery syntax; literal search remains available.
 */
const groups = [
  ["invoice", "factura", "billing", "facturacion", "bill"],
  ["payment", "pago", "payments", "pagos", "cobro", "collection"],
  ["meeting", "reunion", "reuniones", "meeting", "appointment", "cita"],
  ["deadline", "vencimiento", "due", "plazo"],
  ["task", "tarea", "tasks", "tareas", "todo", "pendiente"],
  ["customer", "cliente", "client", "clientes", "customers"],
  ["proposal", "propuesta", "quote", "cotizacion", "quotation"],
  ["budget", "presupuesto", "spending", "gastos", "expense"],
  ["report", "informe", "reporte", "reporting"],
  ["calendar", "calendario", "schedule", "agenda"],
  ["password", "contrasena", "credential", "credencial"],
  ["automation", "automatizacion", "workflow", "flujo"],
  ["document", "documento", "file", "archivo"],
  ["purchase", "compra", "order", "pedido"],
  ["notification", "notificacion", "alert", "alerta"],
  ["marketing", "mercadeo", "advertising", "publicidad"],
  ["plan", "planning", "planificacion", "planeacion"],
  ["supplier", "proveedor", "vendor"],
];
const stop = new Set([
  "a",
  "an",
  "the",
  "my",
  "me",
  "i",
  "of",
  "for",
  "and",
  "or",
  "to",
  "in",
  "on",
  "is",
  "are",
  "find",
  "show",
  "about",
  "where",
  "what",
  "with",
  "el",
  "la",
  "los",
  "las",
  "de",
  "del",
  "un",
  "una",
  "mi",
  "mis",
  "para",
  "por",
  "y",
  "o",
  "en",
  "es",
  "son",
  "buscar",
  "busca",
  "encuentra",
  "donde",
  "que",
  "con",
]);

export function searchTokens(query: string) {
  return [
    ...new Set(
      query
        .normalize("NFKD")
        .replace(/\p{M}/gu, "")
        .toLowerCase()
        .match(/[a-z0-9]{2,}/g) ?? [],
    ),
  ]
    .filter((t) => !stop.has(t))
    .slice(0, 8);
}

export function conceptSearch(query: string) {
  const tokens = searchTokens(query);
  // Empty or non-Latin input still uses the server's literal substring match.
  if (!tokens.length) return { direct: "zztrinitemptyquery", expanded: "zztrinitemptyquery" };
  return {
    direct: tokens.join(" & "),
    expanded: tokens
      .map((t) => {
        const list = [...new Set(groups.find((g) => g.includes(t)) ?? [t])];
        return list.length === 1 ? t : "(" + list.join(" | ") + ")";
      })
      .join(" & "),
  };
}

export interface KnowledgeResult {
  kind: string;
  id: string;
  title: string;
  match?: "exact" | "title" | "content" | "related";
}
