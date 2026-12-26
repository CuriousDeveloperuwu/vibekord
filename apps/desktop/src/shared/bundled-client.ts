type TBundledClientEntry = {
  // where the bundled files live, with a trailing slash
  baseUrl: string;
  scripts: string[];
  preloads: string[];
  styles: string[];
};

const getAttribute = (tag: string, name: string) =>
  new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

// The app's own build output, so the simple form Vite writes is enough.
const parseClientEntry = (
  html: string,
  baseUrl: string
): TBundledClientEntry | null => {
  const resolve = (value: string | undefined) =>
    value ? [new URL(value, baseUrl).toString()] : [];
  const links = html.match(/<link\s[^>]*>/g) ?? [];
  const linksWith = (rel: string) =>
    links
      .filter((tag) => getAttribute(tag, 'rel') === rel)
      .flatMap((tag) => resolve(getAttribute(tag, 'href')));
  const scripts = (html.match(/<script\s[^>]*>/g) ?? []).flatMap((tag) =>
    resolve(getAttribute(tag, 'src'))
  );

  if (scripts.length === 0) return null;

  return {
    baseUrl,
    scripts,
    preloads: linksWith('modulepreload'),
    styles: linksWith('stylesheet')
  };
};

export { parseClientEntry };
export type { TBundledClientEntry };
