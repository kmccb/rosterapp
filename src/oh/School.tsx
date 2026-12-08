import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { SchoolGame, SchoolSeason } from '../ohio/stateModel';
import { SkyIcon } from '../components/SkyIcon';
import { describeSky, worthMentioning } from '../schedule/weather';
import { isDemo } from './demo';
import { countVisit } from './visits';
import { installAs } from './install';
import { leagueTable, type LeagueRow } from './leagueTable';
import { LookupTab, TeamTab } from './RosterTabs';
import { averageLabel, dayLabel, loadRegion, type RegionTable } from './regions';
import { PlayerSheet } from './PlayerSheet';
import { StatsTab } from './StatsTab';
import { ScheduleTab } from './ScheduleTab';
import { asFixtures, nextFixture, nextGameNote, pastedGames, type Fixture } from './scheduleView';
import { loadScores, withScores, type ScoresFile } from './scores';
import { weeksFrom } from '../maxpreps/weeks';
import { playerKey } from '../stats/statsMatch';
import type { Player } from '../types';
import { loadTeamStats, matchTeamStats, type TeamStats } from './teamStats';
import {
  keptSchoolSports,
  loadSchoolRoster,
  loadSchoolSports,
  lookFor,
  type SchoolIdentity,
  type SchoolRoster,
} from './rosterStore';
import { applyLook, clearLook, lookGround, type LightColors } from './look';
import { useMode } from './mode';
import { ModeButton } from './ModeButton';
import { SportGlyph } from './SportGlyph';
import { hubSports, inSeason, seasonNote, sortSportsForNow, sportLabel } from './sportSeasons';
import {
  chosenSport,
  keptLeagueTable,
  loadSeason,
  loadWeather,
  rememberLeagueTable,
  rememberSport,
  type FixtureWeather,
} from './store';

/** "2026-08-21" -> { day: "21", month: "Aug" }, in the reader's own locale —
 * a stacked pair rather than one long string, because a weekday plus a
 * month plus a day was wide enough to overlap the opponent's name on a
 * phone. The weekday drops; the header above each list already says
 * "Coming up" or "Played". */
const fixtureDate = (g: SchoolGame): { day: string; month: string } => {
  const d = new Date(`${g.date}T12:00:00`);
  return {
    day: d.toLocaleDateString(undefined, { day: 'numeric' }),
    month: d.toLocaleDateString(undefined, { month: 'short' }),
  };
};

/**
 * What it will be like to stand there.
 *
 * Poland's Schedule screen has had this since it existed and this is the same
 * treatment, deliberately: sky, temperature, and only the rain or the wind
 * worth mentioning. A forecast that lists every number for a still, dry evening
 * is noise above the thing people opened this screen for.
 *
 * Written out here rather than imported, because the original lives inside
 * `src/screens/Schedule.tsx` and nothing under `src/oh/` may reach into the
 * root app's runtime — the same rule `src/oh/look.ts` observes by duplicating
 * `src/theme/theme.ts`'s color math. The two pieces it uses are imported
 * rather than copied because both are genuinely pure: `describeSky` and
 * `worthMentioning` import nothing at all, and `SkyIcon` imports only them.
 *
 * `.forecast` and its parts come from the shared stylesheet, which `/oh/`'s
 * entry loads; `oh.css` only says how the line sits inside a fixture row.
 */
function Forecast({ weather }: { weather: FixtureWeather }) {
  const notes = [
    worthMentioning(weather.precipChance) ? `${weather.precipChance}% rain` : null,
    weather.windMph >= 12 ? `${weather.windMph} mph wind` : null,
  ].filter(Boolean);

  return (
    <p className="forecast">
      <SkyIcon code={weather.code} day={weather.day} />
      <span className="forecast-temp">{weather.tempF}°</span>
      <span className="forecast-sky">{describeSky(weather.code)}</span>
      {notes.length > 0 && <span className="forecast-note">{notes.join(' · ')}</span>}
    </p>
  );
}

type SchoolTab = 'lookup' | 'team' | 'schedule' | 'stats' | 'league';

const SCHOOL_TABS: Array<{ id: SchoolTab; label: string }> = [
  { id: 'lookup', label: 'Lookup' },
  { id: 'team', label: 'Team' },
  { id: 'schedule', label: 'Schedule' },
];

/** Only football gets this tab, and only with something to put on it — a
 * conference the seller filled in, or the school's playoff region — so it
 * hangs on the end of the rest rather than living among them. */
const LEAGUE_TAB: { id: SchoolTab; label: string } = { id: 'league', label: 'League' };

/** Only a sport with a stats file whose names are on the roster gets this one.
 * It sits where Poland's does, after Schedule and before League. */
const STATS_TAB: { id: SchoolTab; label: string } = { id: 'stats', label: 'Stats' };

/**
 * The frame every state of this page hangs in.
 *
 * The root app's shell, borrowed whole: `.app` is a full-height flex column,
 * `.header` is pinned above it at `flex: none`, and whatever follows takes the
 * rest of the viewport and scrolls inside itself. Until now this page was a
 * single `.screen` sitting in normal document flow, where `.screen`'s `flex: 1`
 * and the keypad's `flex: none` both meant nothing — which is why the keys
 * landed halfway down the page instead of under the reader's thumb.
 *
 * The directory does not share this container: `Directory.tsx` returns its own
 * `.screen` and hands off to this component only when a school is chosen, so
 * wearing `.app` here changes nothing on the picker.
 *
 * `head` is optional because the two waiting states — a failed fetch, a season
 * still in flight — have no school name to pin yet, and an empty bar with a
 * rule under it would just be furniture.
 */
const Frame = ({ head, children }: { head?: ReactNode; children: ReactNode }) => (
  <div className="app">
    {head && <div className="header oh-school-header">{head}</div>}
    {children}
  </div>
);

/**
 * One school's season: what is coming, and what has happened.
 *
 * The same order the Schedule tab settled on — next game first, results
 * underneath most recent first — because the two games either side of tonight
 * are the pair anybody is actually comparing.
 *
 * A school with a paid roster gets the tab bar: Lookup, Team and Schedule,
 * themed in the school's own colors. A school without one gets today's
 * single scroll — schedule, scores, and an invitation to add a roster —
 * unchanged, because most schools on this site will never have one.
 *
 * A school that sells more than one sport gets a hub in front of all that: a
 * grid of tiles, in-season first, one tap into the sport you came for and one
 * tap back. A school with only football never sees it, which is nearly every
 * school in the state — the hub has to earn its place before it appears.
 */
export function School({ slug, onChange }: { slug: string; onChange: () => void }) {
  const [season, setSeason] = useState<SchoolSeason | null>(null);
  const [failed, setFailed] = useState(false);
  const [roster, setRoster] = useState<SchoolRoster | null>(null);
  const [chosenTab, setTab] = useState<SchoolTab>('lookup');
  // A team whose numbers are not given out yet (a freshman list early in the
  // season) has nothing for the keypad to find, so it opens on Team and the
  // Lookup tab stays away until the numbers arrive.
  const unnumbered = !!roster && roster.players.length > 0 && !roster.players.some((p) => p.number.trim());
  const tab: SchoolTab = unnumbered && chosenTab === 'lookup' ? 'team' : chosenTab;
  // The player whose card is open. It is drawn over the page rather than in
  // place of the tab, so the tab underneath keeps its search, its filters and
  // where it was scrolled to, and Back returns to exactly that. A change of
  // school or sport closes it.
  const [openPlayer, setOpenPlayer] = useState<Player | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  // null is not "no sports" — it is "couldn't ask": offline on a first visit,
  // or a deploy running ahead of the migration behind the sports door. The
  // site falls back to the football-only page it was, rather than showing a
  // reader a hub built out of a failure.
  const [live, setLive] = useState<string[] | null>(null);
  // The same answer, kept whole, for the sake of the colors and the crest on
  // it. The sports list is held separately above rather than read back out of
  // here, because what the memo and the roster effect below key on is that
  // array's referential sameness — and a sports array reached through a
  // freshly fetched object is a fresh array every time, however identical its
  // contents. See the setLive call below.
  const [identity, setIdentity] = useState<SchoolIdentity | null>(null);
  const [sportsSettled, setSportsSettled] = useState(false);
  const [sport, setSport] = useState<string | null>(null);
  useEffect(() => setOpenPlayer(null), [slug, sport]);
  // The phone's own back button closes a card rather than leaving the page:
  // opening one adds a history entry, and going back from it lands here.
  useEffect(() => {
    const onPop = () => setOpenPlayer(null);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  // Whether the roster behind the chosen sport has been asked for yet. A tile
  // tap sets the sport and the effect below clears the roster, so without
  // this the next render is the hub the reader just tapped out of — nothing
  // happens on screen until the network answers.
  const [rosterFetch, setRosterFetch] = useState<'idle' | 'loading' | 'done'>('idle');
  const [teamStats, setTeamStats] = useState<TeamStats | null>(null);
  const [scores, setScores] = useState<ScoresFile | null>(null);
  // The table the network built, and the member list it was built for. The key
  // is what stops a re-entry into the tab refetching ten school files, and what
  // stops a previous school's table flashing up under this school's conference
  // name while the new one is still in the air.
  const [leagueRows, setLeagueRows] = useState<LeagueRow[] | null>(null);
  const [leagueKey, setLeagueKey] = useState<string | null>(null);
  // A run that came back short of the conference it asked for, held apart from
  // the pinned pair above precisely because it must not pin: it is drawn only
  // when there is nothing better, it says on screen that it is short, and it is
  // deliberately not a dependency of the effect below, so setting it neither
  // re-runs that effect nor stops the next visit to the tab from asking again.
  const [shortTable, setShortTable] = useState<{ key: string; rows: LeagueRow[] } | null>(null);
  // The forecast for this school's next fixture, when it has one. Only paying
  // schools do, so on nearly every page in the state this settles as null and
  // the schedule looks exactly as it does today.
  const [weather, setWeather] = useState<FixtureWeather | null>(null);

  useEffect(() => {
    setSeason(null);
    setFailed(false);
    loadSeason(slug)
      .then(setSeason)
      .catch(() => setFailed(true));

    setSport(null);
    // A reader who has been here before already knows which sports this
    // school sells, so the page draws on that copy at once and lets the
    // network refine it. Only a first visit waits — otherwise every one of
    // the 717 school pages would hold its first paint on a round trip, and
    // hold it on a 404 for the whole window between a deploy and the
    // migration behind it.
    const kept = keptSchoolSports(slug);
    setLive(kept?.sports ?? null);
    // Cleared here rather than left to the network, so that following a
    // different school drops the old school's colors on the same render that
    // drops its sports. A returning reader's kept copy puts them straight
    // back up, before the first paint.
    setIdentity(kept);
    setSportsSettled(kept !== null);
    // The catch is belt and braces — loadSchoolSports swallows its own
    // failures — but the invariant lives in another module and the cost of it
    // ever being wrong is every school page stuck on "Loading…" forever. A
    // throw settles as "couldn't ask", which is the football-only fallback.
    loadSchoolSports(slug)
      .then((v) => {
        // null is "couldn't ask", never an answer, so it must not wipe a kept
        // list already on screen. With no kept list `live` is null anyway.
        //
        // An answer that merely agrees with the kept list keeps the kept
        // array. Identity is what the tiles memo and the roster effect below
        // are keyed on, so handing them a fresh array saying the same thing
        // would tear the page the reader is already reading back down to
        // Loading, clear the theme, and fetch the roster a second time.
        if (v !== null) {
          setLive((prev) =>
            prev && prev.length === v.sports.length && prev.every((s, i) => s === v.sports[i])
              ? prev
              : v.sports,
          );
          // No such care needed for the look: the effect that applies it is
          // keyed on the three values inside, not on this object, so an answer
          // that merely agrees with the kept copy costs a render and repaints
          // nothing.
          setIdentity(v);
        }
        setSportsSettled(true);
      })
      .catch(() => {
        setSportsSettled(true);
      });
  }, [slug]);

  /*
   * The forecast, on its own errand.
   *
   * A separate effect from the one above rather than another branch inside it:
   * that effect carries the sports answer, the kept identity and the theme, and
   * its ordering has been got right once already. This is one small file with
   * no bearing on any of that, and it needs a cancellation guard of its own so
   * a slow answer for the school a reader has just left cannot land on the
   * school they are now looking at.
   *
   * Asked for on every school page, not only the paid ones, because there is no
   * way to know which is which before asking — and the file is a couple of
   * hundred bytes, one line per paying school. loadWeather swallows its own
   * failures; the catch is for a jar or a parse that surprises it.
   */
  useEffect(() => {
    setWeather(null);

    let current = true;
    loadWeather(slug)
      .then((w) => {
        if (current) setWeather(w);
      })
      .catch(() => {
        // No forecast is the normal state of nearly every page here.
      });

    return () => {
      current = false;
    };
  }, [slug]);

  // In-season sports first, football always present. Recomputed only when the
  // answer changes: the ordering reads the clock, and a tile grid that
  // reshuffled itself on every keystroke elsewhere would be its own bug.
  const tiles = useMemo(() => sortSportsForNow(hubSports(live ?? []), new Date()), [live]);

  // The same normalization hubSports applies to what it draws. A row stored
  // as "Volleyball " becomes the tile "volleyball", and a tile whose name
  // can't be found in the raw list is a tile that could never fetch the
  // roster behind it — a dead tap, forever. Compare like with like. Null
  // stays null: "couldn't ask" is not an empty list.
  const liveSports = useMemo(() => live?.map((s) => s.trim().toLowerCase()) ?? null, [live]);

  // Each sport's next game, for the hub's rows. Football's is the directory's;
  // any other sport's comes from its own schedule, asked for through the same
  // door its page uses, so the answer is kept and the page opens on it warm.
  // Only while the hub is the screen: a sport page has no use for the rest.
  const [hubNext, setHubNext] = useState<Record<string, Fixture>>({});
  useEffect(() => {
    setHubNext({});
    if (sport !== null || tiles.length < 2) return;
    let current = true;
    const found = (s: string, games: SchoolGame[]) => {
      const next = nextFixture(asFixtures(games), new Date());
      if (current) setHubNext((was) => (next ? { ...was, [s]: next } : was));
    };
    for (const s of tiles) {
      if (s === 'football') {
        if (season) found(s, season.games);
      } else if (liveSports?.includes(s)) {
        loadSchoolRoster(slug, s)
          .then((r) => r?.schedule?.length && found(s, pastedGames(r.schedule)))
          .catch(() => {
            /* a row with no next game keeps its season note */
          });
      }
    }
    return () => {
      current = false;
    };
  }, [slug, sport, tiles, liveSports, season]);

  // Which sport the reader lands on. One tile is not a choice — go straight
  // in; that is the whole state of the site today and must stay invisible.
  // Otherwise the sport they opened last, if the school still sells it, and
  // failing that the hub.
  useEffect(() => {
    if (!sportsSettled) return;
    const remembered = chosenSport(slug);
    setSport(
      tiles.length === 1
        ? tiles[0]
        : remembered && tiles.includes(remembered)
          ? remembered
          : null,
    );
  }, [slug, sportsSettled, tiles]);

  useEffect(() => {
    // A roster failure — no signal, no live roster, whatever — must never
    // block the season above it. That's the one thing every school gets.
    setRoster(null);
    // Football opens on the keypad, because in the stands the question is who
    // just made that tackle. Any other sport opens on its schedule — a gym
    // is small enough to read a name off a shirt, and what a parent opens the
    // page for mid-week is when and where the next game is. A sport with no
    // schedule pasted falls back to the keypad once its roster says so.
    setTab(sport && sport !== 'football' ? 'schedule' : 'lookup');
    // Football is asked for even when the live list is unknown, because that
    // is exactly what the page did before the hub existed. A known-empty list
    // is a different answer: this school sells nothing, so nothing is fetched.
    if (sport && (liveSports?.includes(sport) ?? sport === 'football')) {
      // Two taps on a slow connection — volleyball, then basketball — can
      // land in the order they were asked for or the other one. Without this
      // flag the loser of that race wins the screen: the tab bar says
      // basketball while the players, the pasted schedule and the colors are
      // volleyball's, and it stays that way, because nothing re-renders to
      // correct it. Only the fetch this effect started may answer it.
      let current = true;
      setRosterFetch('loading');
      loadSchoolRoster(slug, sport)
        .then((r) => {
          if (current) {
            setRoster(r);
            if (sport !== 'football' && !r?.schedule?.length) setTab('lookup');
            setRosterFetch('done');
          }
        })
        .catch(() => {
          if (current) {
            setRoster(null);
            setRosterFetch('done');
          }
        });
      return () => {
        current = false;
      };
    }
    // Nothing to wait for: no sport chosen, or one this school doesn't sell.
    setRosterFetch('done');
  }, [slug, sport, liveSports]);

  // What to paint the page in: the sport's own row wins field by field and the
  // school's identity fills in the rest. The rule itself lives in rosterStore,
  // where it is pure and pinned by tests; these three lines are only it being
  // spread out for the effect below to key on.
  const look = lookFor(roster, identity);
  const ground = look?.colors?.ground ?? null;
  const accent = look?.colors?.accent ?? null;
  const text = look?.colors?.text ?? null;
  const plate = look?.colors?.plate ?? null;
  const nickname = look?.colors?.nickname ?? null;
  const crest = look?.logo ?? null;
  // The seller's own light page, if there is one, flattened to its three
  // values for the same reason as the rest: an equal set must not repaint.
  const lightGround = look?.colors?.light?.ground ?? null;
  const lightAccent = look?.colors?.light?.accent ?? null;
  const lightText = look?.colors?.light?.text ?? null;
  const light = useMemo<LightColors | undefined>(
    () => (lightGround && lightAccent && lightText ? { ground: lightGround, accent: lightAccent, text: lightText } : undefined),
    [lightGround, lightAccent, lightText],
  );

  // The look lifecycle. Applied to document.documentElement — the wallpaper
  // lives on body::before, outside this component's own tree — so it has to
  // be taken back down again, not just left to be overwritten: the cleanup
  // fires on unmount and whenever the look itself changes, which covers a
  // slug change even on a future Directory that stops routing through its own
  // null step between schools.
  //
  // The identity arrives before any roster does, and that is the point: the
  // hub is the first screen anybody sees and it carries no roster to get a
  // look from, so it used to sit in default navy while the crest appeared
  // only once football had loaded. Now the hub is dressed and the sport page
  // inherits rather than flashing.
  //
  // Keyed on the values rather than on the objects holding them, so a
  // refetch that agrees with what is already on screen does not strobe the
  // page through the default theme and back.
  //
  // The mode is part of the look: a fan's light/dark choice repaints the page
  // through the same door, and is taken down with it.
  const [mode, toggleMode] = useMode();
  useEffect(() => {
    if (!ground || !accent) return;
    applyLook(
      { ground, accent, text: text ?? undefined, plate: plate ?? undefined, logo: crest ?? undefined, light },
      undefined,
      mode,
    );
    return () => clearLook();
  }, [ground, accent, text, plate, crest, mode, light]);

  // A school that is live on the paid tier installs as itself — its name, its
  // crest, straight onto its page (src/oh/install.ts). The identity answering
  // with any sport is what says it is live; the demo is not a school anybody
  // should be putting on a home screen.
  const schoolName = season?.school.name ?? null;
  const paidLive = (identity?.sports.length ?? 0) > 0;
  useEffect(() => {
    if (!paidLive || !schoolName || isDemo()) return;
    // The browser bar takes the page's own background, light or dark.
    return installAs(slug, schoolName, ground && accent && lookGround({ ground, accent, light }, mode));
  }, [slug, paidLive, schoolName, ground, accent, mode, light]);

  // The same signal says the open is worth counting for the seller's panel:
  // one call per school per page load, nothing about who (src/oh/visits.ts).
  useEffect(() => {
    if (paidLive) void countVisit(slug);
  }, [slug, paidLive]);

  /*
   * The conference, and the schools whose seasons it is folded out of.
   *
   * Football only: the standings come from the directory's own files, and the
   * directory only knows football. Every other sport's fixtures arrive as a
   * paste with no opponent slugs on them, so there is nothing to find another
   * school's season by.
   *
   * The school's own slug goes on the front of the member list without being
   * asked. It is trivially in its own conference, and leaving that to the
   * seller would make one forgotten tap a way to publish a table the paying
   * school is missing from.
   */
  // Season stats ride on a roster: they are part of the paid page, and without
  // names to hang them on there is nothing to print. Asked for once a roster
  // has landed, and thrown away with it — the flag is the roster effect's, for
  // the roster effect's reason, since volleyball's answer must not arrive late
  // onto basketball's page.
  const hasRoster = roster !== null;
  useEffect(() => {
    setTeamStats(null);
    if (!hasRoster || !sport) return;
    let current = true;
    loadTeamStats(slug, sport)
      .then((s) => {
        if (current) setTeamStats(s);
      })
      .catch(() => {
        /* no stats is the ordinary case */
      });
    return () => {
      current = false;
    };
  }, [slug, sport, hasRoster]);

  // Finals from MaxPreps for a schedule that comes with none (basketball's
  // calendar carries fixtures only). Football's scores are the directory's.
  // Keyed like the stats, so one sport's answer can't land on another's page.
  useEffect(() => {
    setScores(null);
    if (!hasRoster || !sport || sport === 'football') return;
    let current = true;
    loadScores(slug, sport).then((f) => {
      if (current) setScores(f);
    });
    return () => {
      current = false;
    };
  }, [slug, sport, hasRoster]);

  // The playoff rankings, for football on a paid page — the same terms the
  // stats come on, and fetched the same way. Every school in the state is in
  // the committed files; which pages draw them is decided here.
  const [region, setRegion] = useState<RegionTable | null>(null);
  useEffect(() => {
    setRegion(null);
    if (!hasRoster || sport !== 'football') return;
    let current = true;
    loadRegion(slug)
      .then((r) => {
        if (current) setRegion(r);
      })
      .catch(() => {
        /* no rankings is no table, not a fault */
      });
    return () => {
      current = false;
    };
  }, [slug, sport, hasRoster]);

  // Matched against the roster this page actually has, so a row for somebody
  // the roster does not carry is left out rather than shown unnamed. Null when
  // nothing matched: a tab with nobody in it is worse than no tab.
  const statTotals = useMemo(() => {
    if (!roster || !teamStats) return null;
    const byPlayer = matchTeamStats(teamStats.rows, roster.players);
    return Object.keys(byPlayer).length > 0 ? byPlayer : null;
  }, [roster, teamStats]);

  /*
   * The season a game at a time, for the card: the stats job's copies of the
   * totals after each game, less the one before (src/maxpreps/weeks.ts), each
   * week named for the game the directory says was played. Matched to the
   * roster the same way the totals are, so a card and the Stats tab can never
   * disagree about whose numbers are whose.
   */
  const weeks = useMemo(() => {
    if (!roster || !teamStats?.snapshots.length || sport !== 'football') return [];
    const scored = (season?.games ?? [])
      .filter((g) => g.result)
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((g) => ({ date: g.date, opponent: g.opponent }));
    // A week is named for a game only when the two sources agree how many have
    // been played. A forfeit, or a score one side has and the other has not
    // yet, would otherwise shift every name after it by one; a week called
    // "Game 9" is less helpful than one called "McDonald" but it is not wrong.
    const latest = Math.max(...teamStats.snapshots.map((s) => s.games));
    const played = scored.length === latest ? scored : [];
    return weeksFrom(teamStats.snapshots, played).map((week) => ({
      week,
      byPlayer: matchTeamStats(week.rows, roster.players),
    }));
  }, [roster, teamStats, season, sport]);

  // Only a school with season stats has a card worth opening; the rest keep
  // their rows as the plain lists they always were.
  const showCard = (p: Player) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    history.pushState({ ohCard: true }, '');
    setOpenPlayer(p);
  };
  const closeCard = () => {
    if ((history.state as { ohCard?: boolean } | null)?.ohCard) history.back();
    else setOpenPlayer(null);
    // Focus goes back to the row that opened it, not to the top of the page.
    requestAnimationFrame(() => opener.current?.focus());
  };
  const openCard = statTotals ? showCard : undefined;

  const conference = sport === 'football' ? (roster?.league ?? null) : null;
  const members = useMemo(
    () => (conference ? [...new Set([slug, ...conference.members])] : []),
    [slug, conference],
  );
  // The list as one comparable value, so the effect below can be keyed on what
  // the members *are* rather than on the identity of the array holding them —
  // a fresh roster fetch that agrees with the last one must not refetch.
  const membersKey = members.join(',');

  useEffect(() => {
    // Ten school files is not a download to make on every football page view.
    // The tab pays for its own data, once, the first time it is opened.
    if (tab !== 'league' || !membersKey || leagueKey === membersKey) return;

    let current = true;
    // Split rather than close over `members`: the key already says exactly
    // which schools this run is for, and one dependency cannot disagree with
    // itself the way two can.
    const asked = membersKey.split(',');
    Promise.all(asked.map((member) => loadSeason(member).catch(() => null)))
      .then((got) => {
        if (!current) return;
        // A member whose file never came — a mistyped slug, a school that fell
        // out of the directory, a dead signal — is simply absent. leagueTable
        // drops it and counts the rest.
        const rows = leagueTable(
          got.filter((s): s is SchoolSeason => s !== null),
          asked,
        );

        /*
         * The whole conference or none of it — the rule rosterStore keeps for
         * a league it parses, kept here for a league it fetches.
         *
         * Counting the rows against the members *asked for* is the whole of
         * it. Four of ten timing out on the signal at a ground — the exact
         * evening this app exists for — leaves a six-row table under a heading
         * naming a ten-school conference, and a standings table missing a
         * member is a table that says the wrong school is top. So only a run
         * that brought back everybody is kept for offline and pinned as the
         * answer for this conference; a short one is neither.
         */
        if (rows.length === asked.length) {
          rememberLeagueTable(slug, membersKey, rows);
          setLeagueRows(rows);
          setLeagueKey(membersKey);
          return;
        }

        // Short. A table kept from a run that had everybody beats one built
        // now out of whoever answered — including the case this branch used to
        // be written for, a dead signal, where loadSeason resolves the
        // followed school and nobody else. A table that was right on Saturday
        // must not be replaced by a shorter one, or by a sentence saying the
        // conference hasn't reported.
        if (keptLeagueTable(slug, membersKey)) return;
        // Nothing kept, so what came back is all there is. It is drawn with a
        // line saying it is short, and nothing is pinned — leaving the tab and
        // coming back asks the missing schools again.
        setShortTable({ key: membersKey, rows });
      })
      .catch(() => {
        // Each loadSeason is caught on its own, but leagueTable reads fields
        // loadSeason never validates — a member file with no `games` on it
        // throws here rather than resolving. Unhandled that is a rejection
        // nobody sees and a tab left on "Loading…" for good; settled, it is
        // the kept table if there is one and the honest short-table line if
        // there is not.
        if (current) setShortTable({ key: membersKey, rows: [] });
      });

    return () => {
      current = false;
    };
  }, [tab, membersKey, leagueKey, slug]);

  // What this run managed, when it managed less than the conference. Null
  // unless it belongs to the conference on screen now.
  const short = shortTable && shortTable.key === membersKey ? shortTable.rows : null;

  // The kept table stands in until the network has one for this same
  // conference — the rhythm loadSeason and loadSchoolRoster already use, so
  // the tab opens at a ground on what it showed last time rather than on a
  // spinner that never resolves. A short table is the last resort under both,
  // and the reader is told it is one.
  const standings = useMemo(
    () =>
      leagueRows && leagueKey === membersKey
        ? leagueRows
        : (keptLeagueTable(slug, membersKey) ?? short),
    [leagueRows, leagueKey, membersKey, slug, short],
  );

  if (failed) {
    return (
      <Frame>
        <div className="screen">
          <p className="empty-text">Couldn’t load that school. Try again with a signal.</p>
          <button type="button" className="fixture-row is-plain" onClick={onChange}>
            Pick another school
          </button>
        </div>
      </Frame>
    );
  }

  // The sports answer gates the first paint too: landing on football and
  // being bounced to a hub a beat later would be worse than waiting for it.
  if (!season || !sportsSettled) {
    return (
      <Frame>
        <div className="screen">
          <p className="empty-text">Loading…</p>
        </div>
      </Frame>
    );
  }

  // "Springfield Tigers" where the seller gave the nickname. The directory
  // only knows the school's name, so a free page never has one.
  const fullName = nickname ? `${season.school.name} ${nickname}` : season.school.name;

  const headline = (
    <>
      <h1 className="next-card-opponent">{fullName}</h1>
      <p className="filter-line">
        <span>
          {season.school.city}
          {season.record.played > 0 && ` · ${season.record.won}–${season.record.lost}`}
        </span>
      </p>
    </>
  );

  // The name with the crest beside it, wherever the school has one. This is
  // the sport pages' header now — the hub has its own, further down, with a
  // fixed crest plate and the town in place of the record.
  const nameBlock = crest ? (
    <div className="oh-school-head-row">
      <img className="oh-crest" src={crest} alt="" />
      <div>{headline}</div>
    </div>
  ) : (
    headline
  );

  /*
   * A paid school's sport page is headed the way Poland's app is: one small
   * muted uppercase line, "SPRINGFIELD TIGERS", in Poland's own `.title`, and
   * nothing under it, so the keys and the hits get the height the big name and
   * the town-and-record line used to take — Poland's header carries no record
   * either; the results are the Schedule tab's to tell. The crest rides beside the line at the line's own scale, on the
   * plate the seller chose, so it reads as the school's mark rather than a
   * picture. A free directory page keeps the big name and the town: among 717
   * schools, several of them Springfields, the town is how a reader knows they
   * found the right one, and a free page has no nickname to tell them apart.
   */
  const titleLine = (
    <div className="oh-title-row">
      {crest && <img className="oh-title-crest" src={crest} alt="" />}
      <h1 className="title">{fullName}</h1>
      <ModeButton mode={mode} onToggle={toggleMode} />
    </div>
  );

  /*
   * One quiet line saying what this is.
   *
   * A stranger looking at Millbrook has to be able to tell at a glance
   * that all of it is invented. It sits in the footer in the muted voice the
   * rest of the small print uses — the pitch is that this looks like a real
   * page, and a banner across the screen would spend the pitch to make the
   * point.
   */
  const demoNote = isDemo() ? (
    <p className="oh-demo-note">Sample school, players, schedules and scores.</p>
  ) : null;

  /*
   * The demo is shown to one school as if it were their page, so it drops the
   * directory's ways out — following another school, the privacy notice — and
   * keeps only the line saying what is sample. A real school's page keeps both.
   */
  const footer = isDemo() ? (
    demoNote
  ) : (
    <>
      <button type="button" className="fixture-row is-plain" onClick={onChange}>
        <span className="fixture-team">Follow a different school</span>
      </button>

      <p className="filter-line">
        <span>
          <a href="/oh/?privacy">What this site knows, and doesn&rsquo;t</a>
        </span>
      </p>
    </>
  );

  // A sport in flight looks like the page loading, not like the hub the
  // reader just left. 'idle' counts as in flight too: it is the one render
  // between the tile tap and the effect that starts the fetch, and letting
  // the hub paint in that gap is the flicker this is here to prevent.
  // Football is exempt — its page stands without a roster, so it draws the
  // moment the season is in, exactly as it did before any of this existed.
  if (sport !== null && sport !== 'football' && rosterFetch !== 'done') {
    return (
      <Frame>
        <div className="screen">
          <p className="empty-text">Loading…</p>
        </div>
      </Frame>
    );
  }

  /*
   * A school with one sport never sees the hub — the effect above sends the
   * reader straight in, which is the state of nearly every school in the
   * state and has to stay invisible. But that effect runs after paint, so
   * without this the hub gets one frame first. It was survivable when the hub
   * was a couple of small tiles; a full-height band that appears and vanishes
   * is a flash nobody can miss.
   *
   * Not the in-flight gate below and nothing to do with it: this is the frame
   * before a sport has been chosen at all, and it resolves on the very next
   * render, because the effect always chooses when tiles has one entry.
   */
  if (sport === null && tiles.length === 1) {
    return (
      <Frame>
        <div className="screen">
          <p className="empty-text">Loading…</p>
        </div>
      </Frame>
    );
  }

  // A sport whose roster came back null — expired between visits, or a cache
  // miss with no signal — has nothing to show and no theme to show it in.
  // The hub is the honest answer; a dead sport page is not one. Football is
  // exempt: its free page stands on the directory's own schedule and scores.
  if (sport === null || (sport !== 'football' && !roster)) {
    // One reading of the clock for the whole hub, so a row can't be sorted
    // in-season by one call and labelled off-season by the next.
    const now = new Date();
    return (
      /*
       * The hub is a screen, not a page: header pinned, footer pinned, and the
       * sports between them dividing whatever height is left. It wears .app
       * and .header for the shell and the chrome plate, but not Frame — Frame's
       * header carries the sport pages' own inset rules, and the two want
       * opposite things from the same box.
       *
       * The rows are the reason for the arrangement. Each is tall enough to
       * take a 40px name and a 172px watermark, and they share the leftover
       * height between them, so a school with three sports gets three bands
       * filling the phone rather than three tiles floating at the top of it.
       */
      <div className="app oh-hub">
        <div className="header oh-hub-head">
          {/* The plate is there whether or not there is a crest on it yet: a
              school that has paid but not sent its badge gets a quiet square
              in the school's own surface colour rather than a name sliding
              left into the space where the badge goes. */}
          {crest ? (
            <img className="oh-hub-crest" src={crest} alt="" />
          ) : (
            <div className="oh-hub-crest" aria-hidden="true" />
          )}
          <div>
            <h1 className="oh-hub-name">{fullName}</h1>
            {/* No win-loss line here: the hub is in front of every sport this
                school sells, and a football record under the school's name
                would be a claim about all of them. */}
            <p className="oh-hub-city">{season.school.city}, Ohio</p>
          </div>
          <ModeButton mode={mode} onToggle={toggleMode} />
        </div>

        <div className="oh-hub-body">
          {tiles.map((s) => (
            <button
              key={s}
              type="button"
              className={`oh-hub-row${inSeason(s, now.getMonth() + 1) ? '' : ' is-off'}`}
              onClick={() => {
                rememberSport(slug, s);
                setSport(s);
              }}
            >
              <SportGlyph sport={s} className="oh-hub-glyph" />
              <span className="oh-hub-row-text">
                <span className="oh-hub-sport">{sportLabel(s)}</span>
                <span className="oh-hub-note">
                  {hubNext[s] ? `Next · ${nextGameNote(hubNext[s], now)}` : seasonNote(s, now)}
                </span>
              </span>
            </button>
          ))}
        </div>

        {demoNote}

        {!isDemo() && (
          <div className="oh-hub-foot">
            <button type="button" className="oh-hub-change" onClick={onChange}>
              Follow a different school
            </button>
            <a className="oh-hub-privacy" href="/oh/?privacy">
              Privacy
            </a>
          </div>
        )}
      </div>
    );
  }

  const played = season.games.filter((g) => g.result);
  const coming = season.games.filter((g) => !g.result);

  /*
   * Which fixture the forecast belongs on: the one it names, and no other.
   *
   * Matching on the date rather than simply taking the first fixture in the
   * list is what makes a stale file harmless. The refresh picks the next game
   * that has not been played *and* has not already happened; this list shows
   * every game without a score on it, which for a day or two after a Friday is
   * a longer list. When the two disagree nothing matches and nothing prints,
   * which is the right answer — the schedule is exactly today's screen, and a
   * school with no forecast shows no forecast rather than an empty space where
   * one goes.
   */
  const forecastOn = weather ? coming.findIndex((g) => g.date === weather.date) : -1;

  const schedule = (
    <>
      {coming.length > 0 && (
        <>
          <div className="group-head">Coming up</div>
          {coming.map((g, i) => {
            const { day, month } = fixtureDate(g);
            return (
              <div className="fixture" key={`${g.date}-${g.opponent}`}>
                <div className="fixture-row">
                  <span className="fixture-date">
                    <span className="fixture-month">{month}</span>
                    {day}
                  </span>
                  <span className="fixture-team">
                    <span className="fixture-ha">{g.home ? 'vs' : 'at'}</span> {g.opponent}
                    <span className="fixture-sub">{g.opponentCity}</span>
                  </span>
                  <span className="fixture-result">{g.kickoff}</span>
                </div>
                {i === forecastOn && weather && <Forecast weather={weather} />}
              </div>
            );
          })}
        </>
      )}

      {played.length > 0 && (
        <>
          <div className="group-head">Played</div>
          {[...played].reverse().map((g) => {
            const { day, month } = fixtureDate(g);
            return (
              <div className="fixture is-played" key={`${g.date}-${g.opponent}`}>
                <div className="fixture-row">
                  <span className="fixture-date">
                    <span className="fixture-month">{month}</span>
                    {day}
                  </span>
                  <span className="fixture-team">
                    <span className="fixture-ha">{g.home ? 'vs' : 'at'}</span> {g.opponent}
                    <span className="fixture-sub">
                      {g.opponentCity}
                      {g.overtime ? ` · ${g.overtime}` : ''}
                    </span>
                  </span>
                  <span className="fixture-result">
                    <span className={`form-chip ${g.result!.won ? 'won' : 'lost'}`}>
                      {g.result!.won ? 'W' : 'L'}
                    </span>{' '}
                    {g.result!.us}–{g.result!.them}
                  </span>
                </div>
              </div>
            );
          })}
        </>
      )}
    </>
  );

  // Leaving by this row forgets the sport as well as closing it — otherwise
  // the next visit would warp straight back past the hub the reader just
  // asked to see.
  //
  // The sport's own name rides on the same line. With three basketball teams
  // behind one hub, every page under it looks alike — same players' school,
  // same colours, same tabs — and the name is the only thing saying whether
  // this is varsity or the freshmen.
  const back = tiles.length >= 2 && sport && (
    <div className="oh-sport-bar">
      <button
        type="button"
        className="oh-sport-back"
        onClick={() => {
          rememberSport(slug, null);
          setSport(null);
        }}
      >
        ‹ All sports
      </button>
      <h2 className="oh-sport-name">{sportLabel(sport)}</h2>
    </div>
  );

  const head = (
    <>
      {/* Only a page with a roster gets Poland's line. A paid school's sport
          with no roster of its own (a volleyball-only school's football page,
          or a roster that failed to load) is the free single scroll, and the
          record under the big name is the only place that page shows it. */}
      {look && roster ? titleLine : <div className="oh-school-head">{nameBlock}</div>}

      {back}

      {roster && (
        <nav className="tabs oh-school-tabs" aria-label="Sections">
          {[...SCHOOL_TABS.filter((t) => !(unnumbered && t.id === 'lookup')), ...(statTotals ? [STATS_TAB] : []), ...(conference || region ? [LEAGUE_TAB] : [])].map((t) => (
            <button
              key={t.id}
              type="button"
              className={`tab${tab === t.id ? ' active' : ''}`}
              onClick={() => setTab(t.id)}
              aria-current={tab === t.id ? 'page' : undefined}
            >
              {t.label}
            </button>
          ))}
        </nav>
      )}
    </>
  );

  return (
    <Frame head={head}>
      {roster && openPlayer && (
        <div className="oh-sheet" role="dialog" aria-modal="true" aria-label={`#${openPlayer.number} ${openPlayer.firstName} ${openPlayer.lastName}`}>
          <div className="screen">
            <PlayerSheet
              player={openPlayer}
              season={statTotals?.[playerKey(openPlayer)]}
              weeks={weeks.map((w) => ({ week: w.week, stats: w.byPlayer[playerKey(openPlayer)] }))}
              onBack={closeCard}
            />
          </div>
        </div>
      )}
      {roster ? (
        tab === 'lookup' ? (
          /*
           * The one tab that is not a plain scroll. `.lookup` is the root
           * app's own column — keys at the bottom at `flex: none`, everything
           * above them shrinking and scrolling — and `LookupTab` hands over
           * exactly the pieces that column expects, so the arrangement is
           * the same one Poland's Lookup screen has always used.
           *
           * No footer here, as on Poland's own Lookup screen: the owner wants
           * the keys and the hits alone. The privacy notice and the way to
           * another school stay at the foot of every other tab.
           */
          <div className="lookup oh-lookup">
            <LookupTab players={roster.players} onSelect={openCard} />
          </div>
        ) : (
          <div className="screen">
            {tab === 'team' && (
              <div className="oh-roster">
                <TeamTab players={roster.players} onSelect={openCard} />
              </div>
            )}
            {tab === 'stats' && statTotals && teamStats && (
              <StatsTab
                players={roster.players}
                totals={statTotals}
                updated={teamStats.updated}
                source={teamStats.source}
                onSelect={(key) => {
                  const p = roster.players.find((x) => playerKey(x) === key);
                  if (p) showCard(p);
                }}
              />
            )}
            {/* The playoff picture, which in Ohio is a region's points table and
                not a conference's. It goes first: in October "are we in" is
                the question, and the conference table answers a different one.
                Poland's League tab draws the same table from the same source;
                this is that table's markup over this page's own data. */}
            {tab === 'league' && region && (
              <>
                <div className="group-head">
                  Division {region.division}, Region {region.region}
                </div>
                {(region.caption || region.fetched) && (
                  <p className="filter-line">
                    <span>
                      {[region.caption, dayLabel(region.fetched) && `as of ${dayLabel(region.fetched)}`]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </p>
                )}
                <table className="table-lite">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>School</th>
                      <th>W–L</th>
                      <th>Avg</th>
                    </tr>
                  </thead>
                  <tbody>
                    {region.rows.map((r, i) => (
                      <tr
                        key={r.slug ?? `${r.school}-${i}`}
                        className={
                          [r.slug === slug ? 'is-us' : '', r.qualifying ? 'is-in' : ''].filter(Boolean).join(' ') ||
                          undefined
                        }
                      >
                        <td>
                          {r.rank}
                          {/* The dot is CSS content, which a screen reader
                              does not announce. This says it in words. */}
                          {r.qualifying && <span className="visually-hidden">, in a playoff place</span>}
                        </td>
                        <td>{r.school}</td>
                        <td>{r.record.replace('-', '–')}</td>
                        <td>{averageLabel(r.average)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            {tab === 'league' && conference && (
              <>
                <div className="group-head">{conference.name}</div>
                {standings === null ? (
                  <p className="empty-text">Loading…</p>
                ) : standings.length < 2 ? (
                  /* One row is not a table — it is this school, alone, next to
                     a heading claiming to be a conference. Say what is
                     actually true instead. */
                  <p className="empty-text">Not enough of the conference has reported yet.</p>
                ) : (
                  <>
                    {/* A table built out of whoever answered, under a heading
                        naming a conference it is short of. Saying so is the
                        difference between a reader knowing the table is
                        incomplete and a reader believing the wrong school is
                        top. */}
                    {standings === short && (
                      <p className="filter-line">
                        <span>Some of the conference hasn’t reported yet.</span>
                      </p>
                    )}
                    <table className="table-lite">
                      <thead>
                        <tr>
                          <th>Standings</th>
                          <th>League</th>
                          <th>All</th>
                        </tr>
                      </thead>
                      <tbody>
                        {standings.map((r) => (
                          <tr key={r.slug} className={r.slug === slug ? 'is-us' : undefined}>
                            <td>{r.name}</td>
                            <td>
                              {r.leagueWon}–{r.leagueLost}
                            </td>
                            <td>
                              {r.overallWon}–{r.overallLost}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}
              </>
            )}
            {tab === 'schedule' && (
              <>
                {/* Football's fixtures come from the directory, which every
                    school in the state has. Any other sport can only show what
                    was pasted for it. */}
                {sport === 'football' ? (
                  <ScheduleTab slug={slug} season={season} weather={weather} crest={crest} />
                ) : roster.schedule && roster.schedule.length > 0 ? (
                  <ScheduleTab
                    slug={slug}
                    season={{ ...season, games: pastedGames(withScores(roster.schedule, scores?.games ?? [])) }}
                    weather={null}
                    crest={crest}
                    withHistory={false}
                  />
                ) : (
                  <p className="empty-text">No schedule added yet for {sportLabel(sport)}.</p>
                )}
                {/* An upsell naming another school's app has no place on a
                    page a prospect is being shown as their own. */}
                {!isDemo() && (
                  <p className="filter-line">
                    <span>
                      <a
                        href={`mailto:tom@scottforge.ai?subject=${encodeURIComponent(
                          `An app of our own — ${season.school.name}`,
                        )}`}
                      >
                        Want your own installable app, like Poland&rsquo;s?
                      </a>
                    </span>
                  </p>
                )}
              </>
            )}

            {footer}
          </div>
        )
      ) : (
        <div className="screen">
          {/*
            The reason the directory exists.

            Every school in the state gets a schedule and scores for nothing, and
            the one thing missing is the thing only the school can give — the
            roster. A reader who wanted to know who number seventeen was is the
            best possible person to go and ask for it.
          */}
          <section className="next-card">
            <p className="next-card-label">Roster not added yet</p>
            <p className="next-when">
              {season.school.name} hasn’t published their roster, so there’s no way to look up a
              number yet.
            </p>
            <a
              className="fixture-row is-plain"
              href={`mailto:?subject=${encodeURIComponent(
                `A roster app for ${season.school.name}`,
              )}&body=${encodeURIComponent(
                `I was at the game looking up jersey numbers and found this:\n\n` +
                  `${location.origin}/oh/\n\n` +
                  `${season.school.name}’s schedule and scores are already on it, but the roster ` +
                  `isn’t — that part has to come from the team. Any chance we could get ours added?\n`,
              )}`}
            >
              <span className="fixture-team">Ask the school to add it</span>
            </a>
          </section>

          {schedule}

          {footer}
        </div>
      )}
    </Frame>
  );
}
