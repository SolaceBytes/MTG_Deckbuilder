// Generates a deck primer (Markdown): the deck's goal, how to play it, key cards and stats.

import { ROLE_LABEL, THEMES, detectThemes, detectTribe, rolesOf, themeMatches, type Role } from './analysis';
import { BRACKETS } from './brackets';
import { quality } from './deckBuilder';
import { deckStats, roleSummary, type ResolvedCard } from './stats';
import type { Color, Deck } from './types';

const COLOR_NAME: Record<Color, string> = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green' };

function bar(n: number, max: number, width = 20) {
  return '█'.repeat(max ? Math.round((n / max) * width) : 0) || (n ? '▏' : '');
}

export function generatePrimer(deck: Deck, cards: ResolvedCard[]): string {
  const commanders = cards.filter((c) => c.board === 'commander');
  const main = cards.filter((c) => c.board !== 'maybe');
  const commander = commanders[0]?.card;
  const stats = deckStats(main);
  const themes = deck.themes?.length
    ? THEMES.filter((t) => deck.themes!.includes(t.id))
    : commander
      ? detectThemes(commander)
      : [];
  const tribe = commander ? detectTribe(commander) : undefined;
  const identity = commander?.color_identity ?? [];
  const bracket = deck.bracket ?? stats.bracket.bracket;
  const lines: string[] = [];

  lines.push(`# ${deck.name}`);
  lines.push('');
  if (commander) {
    lines.push(`**Commander:** ${commanders.map((c) => c.name).join(' & ')}  `);
    lines.push(`**Colors:** ${identity.length ? identity.map((c) => COLOR_NAME[c]).join(', ') : 'Colorless'}  `);
  }
  lines.push(`**Target bracket:** ${bracket} – ${BRACKETS[bracket].name}  `);
  lines.push(
    `**Rules check:** fits bracket ${stats.bracket.bracket} (${BRACKETS[stats.bracket.bracket].name}) — ${stats.bracket.reasons.join(', ')}  `,
  );
  lines.push(`**Cards:** ${stats.total} · **Lands:** ${stats.lands} · **Average mana value:** ${stats.avgCmc}`);
  if (stats.price) lines.push(`  \n**Estimated value:** $${stats.price.toFixed(2)} (Scryfall prices)`);
  lines.push('');

  // --- Goal
  lines.push('## Main goal');
  lines.push('');
  const planParts = themes.map((t) => t.plan);
  if (tribe) planParts.unshift(`assemble a critical mass of ${tribe}s and lean on tribal payoffs`);
  if (commander) {
    lines.push(
      planParts.length
        ? `This deck plans to ${joinList(planParts)}. ${commander.name} is the engine: keep it on the battlefield and build around what it rewards.`
        : `This deck is a ${identity.map((c) => COLOR_NAME[c]).join('/') || 'colorless'} good-stuff list: play efficient threats, keep up interaction, and let ${commander.name} generate value every turn.`,
    );
  }
  lines.push('');
  lines.push(`> ${commander ? `**${commander.name}:** ${commander.oracle_text.replace(/\n/g, ' ')}` : ''}`);
  lines.push('');

  // --- How to play
  lines.push('## How to play it');
  lines.push('');
  const ramp = stats.roles.ramp ?? 0;
  lines.push(`1. **Opening hand:** keep hands with 3–4 lands, or 2 lands plus ramp. The deck runs ${stats.lands} lands and ${ramp} ramp pieces.`);
  lines.push(
    `2. **Early turns (1–3):** develop mana and card draw${commander && commander.cmc <= 4 ? `, then cast ${commander.name} on curve` : ''}.`,
  );
  lines.push(`3. **Mid game:** ${themes[0] ? themes[0].plan : 'deploy threats while holding up removal'}. Use removal (${(stats.roles.removal ?? 0) + (stats.roles.counter ?? 0)}) on the biggest threats at the table.`);
  lines.push(
    `4. **Closing out:** ${stats.roles.finisher ? `turn the corner with finishers such as ${keyNames(main, 'finisher', 3)}` : 'swing with your best creatures once blockers are cleared'}${stats.roles.wipe ? `; reset with a board wipe (${stats.roles.wipe}) if you fall behind` : ''}.`,
  );
  lines.push('');

  // --- Key cards
  const key = main
    .filter((c) => c.board === 'main' && !rolesOf(c.card).includes('land'))
    .map((c) => ({ c, s: themeMatches(c.card, themes, tribe).length * 3 + quality(c.card) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, 8);
  if (key.length) {
    lines.push('## Key cards');
    lines.push('');
    for (const { c } of key) {
      const roles = rolesOf(c.card).filter((r) => r !== 'land');
      lines.push(`- **${c.name}**${roles.length ? ` — ${roles.map((r) => ROLE_LABEL[r]).join(', ')}` : ''}`);
    }
    lines.push('');
  }

  // --- Stats
  lines.push('## Stats');
  lines.push('');
  lines.push('### Mana curve (nonland)');
  lines.push('');
  lines.push('```');
  const maxCurve = Math.max(...stats.curve);
  stats.curve.forEach((n, i) => lines.push(`${i === 7 ? '7+' : ` ${i}`} | ${bar(n, maxCurve)} ${n}`));
  lines.push('```');
  lines.push('');
  lines.push('### Card types');
  lines.push('');
  lines.push('| Type | Count |');
  lines.push('|---|---|');
  for (const [t, n] of Object.entries(stats.types).sort((a, b) => b[1] - a[1])) lines.push(`| ${t} | ${n} |`);
  lines.push('');
  lines.push('### Roles');
  lines.push('');
  lines.push('| Role | Count |');
  lines.push('|---|---|');
  for (const r of roleSummary(stats.roles)) lines.push(`| ${r.label} | ${r.count} |`);
  lines.push('');
  if (identity.length) {
    lines.push('### Color requirements');
    lines.push('');
    lines.push('| Color | Pips in costs | Mana sources |');
    lines.push('|---|---|---|');
    for (const c of identity) lines.push(`| ${COLOR_NAME[c]} | ${stats.pips[c]} | ${stats.sources[c]} |`);
    lines.push('');
  }
  if (stats.bracket.gameChangers.length) {
    lines.push(`**Game Changers:** ${stats.bracket.gameChangers.join(', ')}`);
    lines.push('');
  }

  // --- Upgrades
  if (deck.upgrades?.length) {
    lines.push('## Suggested upgrades');
    lines.push('');
    lines.push('| Add | Cut | Why |');
    lines.push('|---|---|---|');
    for (const u of deck.upgrades) lines.push(`| ${u.add.name} | ${u.cut ?? '—'} | ${u.reason} |`);
    lines.push('');
  }

  // --- Decklist
  lines.push('## Decklist');
  lines.push('');
  const groups = new Map<string, ResolvedCard[]>();
  for (const c of main) {
    const g = c.category ?? 'Other';
    groups.set(g, [...(groups.get(g) ?? []), c]);
  }
  for (const [g, list] of groups) {
    lines.push(`**${g}** (${list.reduce((t, c) => t + c.quantity, 0)})  `);
    for (const c of list.sort((a, b) => a.name.localeCompare(b.name))) lines.push(`${c.quantity} ${c.name}  `);
    lines.push('');
  }
  if (deck.notes) {
    lines.push('## Notes');
    lines.push('');
    lines.push(deck.notes);
  }
  return lines.join('\n');
}

function keyNames(cards: ResolvedCard[], role: Role, n: number) {
  return joinList(
    cards
      .filter((c) => rolesOf(c.card).includes(role))
      .slice(0, n)
      .map((c) => c.name),
  );
}

function joinList(items: string[]) {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}
