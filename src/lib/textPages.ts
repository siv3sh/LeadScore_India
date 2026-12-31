import { LEGAL_LINKS } from './company';
import { GUIDE_LINKS } from './guides';

/** Pages of plain text that read the same signed in or not. The build writes them out as finished HTML. */
export const TEXT_PAGES: string[] = [...GUIDE_LINKS, ...LEGAL_LINKS].map(({ to }) => to);

export const isTextPage = (pathname: string) => TEXT_PAGES.includes(pathname);
