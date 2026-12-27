export interface IntegrationAdapter<Provider extends string = string> {
  provider: Provider;
}

/** The network seam: mock and live modes differ only in how requests are sent. */
export type Transport = (url: string) => {
  fetch: typeof fetch;
  token: string;
};

export async function readJson(response: Response) {
  if (!response.ok) throw new Error(`Request failed (${response.status}).`);
  return response.json();
}
