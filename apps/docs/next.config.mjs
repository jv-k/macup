import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMDX } from 'fumadocs-mdx/next';

const withMDX = createMDX();

const here = dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const config = {
  reactStrictMode: true,
  // This app lives in a pnpm workspace; pin the tracing/turbopack root to the
  // monorepo root so Next does not infer it from the wrong lockfile.
  turbopack: {
    root: join(here, '..', '..'),
  },
  // Installation, quick-start, and the-wizard moved from guides/ into the
  // getting-started/ section, and the dashboard page replaced the-wizard
  // (#250). The dashboard page then became a section of its own. Redirect the
  // old URLs so external links survive.
  async redirects() {
    const moved = ['installation', 'quick-start'];
    return [
      ...moved.map((slug) => ({
        source: `/docs/guides/${slug}`,
        destination: `/docs/getting-started/${slug}`,
        permanent: true,
      })),
      ...[
        '/docs/guides/the-wizard',
        '/docs/getting-started/the-wizard',
        '/docs/getting-started/the-dashboard',
      ].map((source) => ({
        source,
        destination: '/docs/dashboard',
        permanent: true,
      })),
      {
        source: '/docs/recipes/upgrade-one-backend-only',
        destination: '/docs/recipes/upgrade-one-plugin-only',
        permanent: true,
      },
      // Verbosity folded into Scripting, and the jq recipe into the CI recipe.
      {
        source: '/docs/guides/verbosity',
        destination: '/docs/guides/scripting#output-modes',
        permanent: true,
      },
      {
        source: '/docs/recipes/json-into-jq',
        destination: '/docs/recipes/use-macup-in-ci#pipe-json-into-jq',
        permanent: true,
      },
      // Common issues split into pages by symptom. The old page no longer
      // lists issues, so it redirects to the section index, which keeps
      // macup doctor first and links to each new page.
      {
        source: '/docs/troubleshooting/common-issues',
        destination: '/docs/troubleshooting',
        permanent: true,
      },
    ];
  },
};

export default withMDX(config);
