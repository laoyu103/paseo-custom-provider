/**
 * "https://api.example.com" for "https://API.example.com/v1/x". Parsed by hand because React
 * Native's URL does not implement `origin` on every platform. Default ports are not normalized,
 * which errs toward treating two spellings of one origin as different.
 */
export function originOfUrl(url: string): string | null {
  const match = url.trim().match(/^(https?):\/\/([^/?#\s]+)/i);
  return match ? `${match[1]!.toLowerCase()}://${match[2]!.toLowerCase()}` : null;
}
