export const W = 4423.310306344174,
  H = 7161.183208922503,
  left = -2211.6581937431483,
  top = -3580.7613537629127,
  S = 0.271290033;
const r = 6378137,
  k = Math.PI / 180,
  a = 21.233534812927246 * k,
  b = -86.73171997070312 * k;
export function geographic(x: number, z: number) {
  return {
    lat: Math.asin(Math.sin(a - z / r) / Math.cosh(x / r)) / k,
    lon: (b + Math.atan2(Math.sinh(x / r), Math.cos(a - z / r))) / k,
  };
}
export function world(lat: number, lon: number) {
  return {
    x: r * Math.atanh(Math.cos(lat * k) * Math.sin(lon * k - b)),
    z: r * (a - Math.atan2(Math.tan(lat * k), Math.cos(lon * k - b))),
  };
}
export const svg = (u: number, v: number) => ({
  x: left + u / S,
  z: top + v / S,
});
export function pixels(x: number, z: number) {
  const { lat, lon } = geographic(x, z);
  return {
    svg: [(x - left) * S, (z - top) * S],
    dem: [((x - left) * 11314) / W - 0.5, ((z - top) * 18317) / H - 0.5],
    satellite: [
      (lon * k * r + 9657302.825793553) / 0.597160062631809,
      (2423588.5213217423 - r * Math.asinh(Math.tan(lat * k))) /
        0.5971822764057401,
    ],
  };
}
export const dx = W / 2400,
  dz = H / 3886;

async function checkAsset(url: string) {
  const response = await fetch(url);
  if (
    !response.ok ||
    (response.headers.get("content-type") || "").includes("text/html")
  )
    throw Error(
      `Missing generated asset ${url}${response.ok ? "" : ` (HTTP ${response.status})`}. Run the asset pipeline and copy public/ (see README.md).`,
    );
  return response;
}
export async function assetJson(url: string) {
  return (await checkAsset(url)).json();
}
export async function assetBytes(url: string) {
  const response = await checkAsset(url);
  try {
    return await new Response(
      response.body!.pipeThrough(new DecompressionStream("gzip")),
    ).arrayBuffer();
  } catch {
    throw Error(
      `Unreadable generated asset ${url} (not valid gzip). Regenerate public/ data (see README.md).`,
    );
  }
}
