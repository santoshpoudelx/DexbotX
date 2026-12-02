import Link from 'next/link';
import { SiteFooter } from '@/components/site-footer';
import { PublicBreadcrumbs } from '@/components/seo/public-page';
import { PUBLIC_PAGE_SEO, createPageMetadata } from '@/lib/seo';

export const metadata = createPageMetadata({ path: '/commands', ...PUBLIC_PAGE_SEO.commands });

const COMMANDS = [
  {
    name: '/setup',
    action: 'Opens an interactive setup panel to toggle and configure Welcome, Goodbye, Economy, and Auto Roles right inside Discord.',
    permission: 'Server Owner, Administrator, or Manage Server.',
    example: '/setup',
  },
  {
    name: '/help',
    action: 'Shows a quick guide on how to configure and use DexBotX.',
    permission: 'Everyone in the server.',
    example: '/help',
  },
  {
    name: '/kick',
    action: 'Removes a member from the server. They can join again with a valid invite.',
    permission: 'Members with Kick Members; DexBotX also needs Kick Members.',
    example: '/kick member:@member reason:Repeated spam',
  },
  {
    name: '/ban',
    action: 'Bans a user from the server. You can choose whether to delete none, one day, or seven days of their messages.',
    permission: 'Members with Ban Members; DexBotX also needs Ban Members.',
    example: '/ban user:@member delete_messages:1 day reason:Repeated abuse',
  },
  {
    name: '/unban',
    action: 'Removes a ban using the user’s Discord ID.',
    permission: 'Members with Ban Members; DexBotX also needs Ban Members.',
    example: '/unban user_id:<Discord user ID> reason:Appeal accepted',
  },
  {
    name: '/timeout',
    action: 'Prevents a member from interacting for a selected duration: 60 seconds, 5 or 10 minutes, 1 hour, 1 day, or 1 week.',
    permission: 'Members with Moderate Members; DexBotX also needs Moderate Members.',
    example: '/timeout member:@member duration:10 minutes reason:Repeated disruption',
  },
  {
    name: '/untimeout',
    action: 'Removes an active timeout from a member.',
    permission: 'Members with Moderate Members; DexBotX also needs Moderate Members.',
    example: '/untimeout member:@member',
  },
  {
    name: '/reward',
    action: 'Claims your daily Dex reward and builds your streak.',
    permission: 'Everyone (when Economy is enabled).',
    example: '/reward',
  },
  {
    name: '/balance',
    action: 'Displays your Dex balance, server rank, streak, and active robbery tools.',
    permission: 'Everyone (when Economy is enabled).',
    example: '/balance',
  },
  {
    name: '/shop & /store',
    action: 'Lists available store items and purchasable server roles.',
    permission: 'Everyone (when Economy is enabled).',
    example: '/shop',
  },
  {
    name: '/buy',
    action: 'Purchases an item or role from the Economy store with autocomplete.',
    permission: 'Everyone (when Economy is enabled).',
    example: '/buy item:Shield',
  },
  {
    name: '/gift',
    action: 'Gifts Dex (up to weekly limits) to an eligible server member.',
    permission: 'Everyone (when Economy is enabled).',
    example: '/gift user:@member amount:100',
  },
  {
    name: '/senddex',
    action: 'Transfers Dex directly from your vault to another server member.',
    permission: 'Everyone (when Economy is enabled).',
    example: '/senddex user:@member amount:500',
  },
  {
    name: '/robuser',
    action: 'Attempts to rob another member using a Robbingusertool.',
    permission: 'Everyone (when Economy is enabled).',
    example: '/robuser user:@member',
  },
  {
    name: '/leaderboard',
    action: 'Shows the top 10 richest members in the server.',
    permission: 'Everyone (when Economy is enabled).',
    example: '/leaderboard',
  },
  {
    name: '/economy',
    action: 'Manages the server economy (on, off, pause, resume, status, give, take, reset, help).',
    permission: 'Server Owner or Administrator.',
    example: '/economy status',
  },
] as const;

export default function CommandsPage() {
  return (
    <>
      <main className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <PublicBreadcrumbs items={[{ name: 'Home', path: '/' }, { name: 'Commands', path: '/commands' }]} />
        <article className="mt-8 space-y-8">
          <header>
            <h1 className="text-balance text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
              DexBotX slash commands
            </h1>
            <p className="mt-5 max-w-3xl leading-7 text-muted-foreground">
              DexBotX includes setup, moderation, and economy slash commands. Discord permissions control who can invoke each command, and moderation actions are checked against role hierarchy.
            </p>
          </header>

          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[60rem] border-collapse text-left text-sm">
              <caption className="sr-only">DexBotX moderation commands, required permissions, and examples</caption>
              <thead className="bg-card">
                <tr>
                  <th scope="col" className="p-4 font-semibold">Command</th>
                  <th scope="col" className="p-4 font-semibold">What it does</th>
                  <th scope="col" className="p-4 font-semibold">Who can use it</th>
                  <th scope="col" className="p-4 font-semibold">Example</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-muted-foreground">
                {COMMANDS.map(({ name, action, permission, example }) => (
                  <tr key={name}>
                    <th scope="row" className="whitespace-nowrap p-4 font-mono font-semibold text-foreground">{name}</th>
                    <td className="p-4">{action}</td>
                    <td className="p-4">{permission}</td>
                    <td className="p-4"><code className="whitespace-nowrap text-xs">{example}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <section aria-labelledby="using-commands">
            <h2 id="using-commands" className="text-2xl font-semibold">Using slash-command examples</h2>
            <p className="mt-3 leading-7 text-muted-foreground">
              Type the command in a server text channel and select the matching option in Discord’s slash-command menu. Replace <code>@member</code> with the member picker and <code>&lt;Discord user ID&gt;</code> with the target user’s numeric ID. The <code>/ban</code> command requires a message-deletion choice, and <code>/timeout</code> requires a duration. Optional reasons can be up to 400 characters.
            </p>
            <p className="mt-3 leading-7 text-muted-foreground">
              For actions against server members, the target’s highest role must be below both the moderator’s and DexBotX’s highest roles. DexBotX cannot moderate the server owner. See <Link className="text-primary underline underline-offset-4" href="/features">all DexBotX features and security details</Link> or the <Link className="text-primary underline underline-offset-4" href="/faq">FAQ</Link>.
            </p>
          </section>

          <section aria-labelledby="dashboard-setup">
            <h2 id="dashboard-setup" className="text-2xl font-semibold">Configure the bot</h2>
            <p className="mt-3 leading-7 text-muted-foreground">
              Use <code>/setup</code> directly in Discord to toggle Welcome, Goodbye, Economy, and Auto Roles, or customize full message templates, cards, and role pricing in the <Link className="text-primary underline underline-offset-4" href="/dashboard">DexBotX dashboard</Link>. Changes sync automatically between Discord and the dashboard. Read the <Link className="text-primary underline underline-offset-4" href="/features/welcome-bot">welcome and goodbye guide</Link> for more detail.
            </p>
          </section>
        </article>
      </main>
      <SiteFooter />
    </>
  );
}
