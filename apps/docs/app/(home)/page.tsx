import Image from 'next/image';
import Link from 'next/link';

const nextSteps = [
  {
    href: '/docs/getting-started/set-up',
    title: 'Set up macup',
    body: 'From the Mac you have to a setup that stays current.',
  },
  {
    href: '/docs/dashboard',
    title: 'The Dashboard',
    body: 'Every package you track, with the verbs one key away.',
  },
  {
    href: '/docs/guides/configuration',
    title: 'Configuration',
    body: 'The applist, and how to keep it in your dotfiles.',
  },
  {
    href: '/docs/reference/plugins',
    title: 'Reference',
    body: "Each plugin's commands and flags, generated from the CLI.",
  },
];

const pillars = [
  {
    href: '/docs/guides/checking-outdated',
    title: 'One outdated view',
    body: 'Every plugin in one command.',
  },
  {
    href: '/docs/guides/bundles',
    title: 'Bundles',
    body: 'Named sets of packages across plugins.',
  },
  {
    href: '/docs/concepts/selective-updates',
    title: 'Pins and skips',
    body: 'Hold back one package, not the whole run.',
  },
  {
    href: '/docs/guides/safe-updates',
    title: 'Undo',
    body: 'Put back the applist, or the last update run.',
  },
];

export default function HomePage() {
  return (
    <main className="flex flex-1 flex-col items-center gap-12 px-4 py-20">
      <div className="flex flex-col items-center gap-5 text-center">
        <h1 className="font-mono text-5xl font-bold tracking-tight sm:text-6xl">macup</h1>
        <p className="max-w-2xl text-lg text-fd-muted-foreground">
          Install bundles of apps and tools for your workflows, and keep every package and app on
          your Mac up to date from one place: Homebrew, npm, pnpm, pip, Go, Cargo, the App Store,
          Xcode and macOS updates.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/docs/getting-started/set-up"
            className="rounded-lg bg-fd-primary px-5 py-2.5 font-medium text-fd-primary-foreground transition-opacity hover:opacity-90"
          >
            Set up macup
          </Link>
          <Link
            href="/docs/reference/plugins"
            className="rounded-lg border border-fd-border px-5 py-2.5 font-medium transition-colors hover:bg-fd-accent"
          >
            Reference
          </Link>
        </div>
        <pre className="rounded-lg border border-fd-border bg-fd-card px-4 py-3 text-sm">
          <code>brew install jv-k/tap/macup</code>
        </pre>
        <p className="text-sm text-fd-muted-foreground">macOS 13 (Ventura) or later.</p>
      </div>

      <div className="grid w-full max-w-3xl grid-cols-1 gap-4 sm:grid-cols-2">
        {nextSteps.map((card) => (
          <Link
            key={card.href}
            href={card.href}
            className="rounded-xl border border-fd-border p-5 transition-colors hover:bg-fd-accent"
          >
            <div className="font-medium">{card.title}</div>
            <div className="mt-1 text-sm text-fd-muted-foreground">{card.body}</div>
          </Link>
        ))}
      </div>

      <div className="grid w-full max-w-3xl grid-cols-2 gap-4 sm:grid-cols-4">
        {pillars.map((pillar) => (
          <Link
            key={pillar.href}
            href={pillar.href}
            className="rounded-lg border border-fd-border p-4 text-sm transition-colors hover:bg-fd-accent"
          >
            <div className="font-medium">{pillar.title}</div>
            <div className="mt-1 text-xs text-fd-muted-foreground">{pillar.body}</div>
          </Link>
        ))}
      </div>

      {/* Neutral card frame so the dark terminal capture sits on the theme's
          own surface in both light and dark mode instead of glaring. */}
      <div className="w-full max-w-3xl rounded-xl border border-fd-border bg-fd-card p-3 shadow-lg sm:p-4">
        <Image
          src="/dashboard/overview.png"
          alt="The macup Dashboard on the Homebrew tab: four tracked formulas, two of them outdated, with the plugin tabs above and the actions below"
          width={1200}
          height={720}
          priority
          className="w-full rounded-lg"
        />
      </div>
    </main>
  );
}
