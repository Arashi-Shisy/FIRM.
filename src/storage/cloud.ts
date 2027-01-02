import { restore, type Game } from "../engine";
export async function encode(g: Game, json = JSON.stringify(g)) {
  const bytes = new Uint8Array(
    await new Response(
      new Blob([json]).stream().pipeThrough(new CompressionStream("gzip")),
    ).arrayBuffer(),
  );
  let binary = "";
  for (let i = 0; i < bytes.length; i += 16384)
    binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return {
    id: g.id,
    name: g.name,
    week: g.week,
    cash: g.cash,
    gzip: btoa(binary),
  };
}
export async function unpackSave(
  state: Game | Awaited<ReturnType<typeof encode>>,
): Promise<unknown> {
  if ("gzip" in state) {
    const bytes = Uint8Array.from(atob(state.gzip), (c) => c.charCodeAt(0));
    state = await new Response(
      new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
    ).json();
  }
  return state;
}
export async function decode(data: {
  state: Game | Awaited<ReturnType<typeof encode>>;
  revision: number;
}) {
  const state = await unpackSave(data.state);
  return restore({ ...(state as object), rev: data.revision });
}
