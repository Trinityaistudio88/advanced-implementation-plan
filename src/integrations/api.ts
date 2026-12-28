/** The one browser client for the same-origin API. Errors carry the server's stable code. */
export async function callApi(path: string, data?: object, method = "POST") {
  const response = await fetch("/v1/" + path, {
    credentials: "same-origin",
    cache: "no-store",
    ...(data
      ? { method, headers: { "content-type": "application/json" }, body: JSON.stringify(data) }
      : {}),
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(typeof result.code === "string" ? result.code : "request_failed");
  return result;
}
