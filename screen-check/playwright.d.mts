/** One thing that is hard to read, hit or follow on the page. */
export interface Finding {
  /** The name of the rule, such as "contrast". Give it to `skip` to leave the rule out. */
  rule: string;
  title: string;
  /** What was measured, such as "#9CA3AF on #FFFFFF at 14px is 2.53:1". */
  found: string;
  needs: string;
  /** What to change. */
  change: string;
  count: number;
  where: { selector: string; text: string }[];
}

export interface Options {
  /** Rules to leave out. */
  skip?: string[];
  /** The text sizes your design allows, in pixels. Other sizes become findings. */
  scale?: number[];
}

/** A Playwright page, whichever Playwright package it comes from. */
interface Page {
  evaluate(script: string): Promise<unknown>;
}

/** Checks the page as it stands now and returns the findings. */
export function checkScreen(page: Page, options?: Options): Promise<Finding[]>;

/** The findings, how many texts were read, how many sit on a picture, and the width the page laid itself out at. */
export function readScreen(
  page: Page,
  options?: Options,
): Promise<{ findings: Finding[]; texts: number; unread: number; width: number }>;
