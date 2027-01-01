// What changed and when, newest first. The page shows this under "What's new", and the first entry is
// the current version. Write for people making films: what they can now do, in plain words.
export const RELEASES = [
  { version: '1.4', date: '2026-12-31', title: 'End it your way', items: [
    'You can leave next year off the end of your film. This year gets the extra seconds.',
    'Films carry a small Humblebrag line at the bottom. You can turn it off in the editor.',
    'This list, so you can see what has changed.',
  ] },
  { version: '1.3', date: '2026-12-31', title: 'Race floors', items: [
    'HYROX and other hybrid fitness races get a race floor with stations and athletes, instead of a map.',
  ] },
  { version: '1.2', date: '2026-12-30', title: 'Garmin', items: [
    'Bring a Garmin account export, or activities saved one at a time from Garmin Connect.',
  ] },
  { version: '1.1', date: '2026-12-30', title: 'Travel, lengths and colours', items: [
    'Trips get a flight across the globe, and a map shows everywhere your year went.',
    'Choose 20, 30 or 45 seconds, or a minute, and what to show off.',
    'Four more colour themes, three of them light.',
  ] },
  { version: '1.0', date: '2026-12-30', title: 'First version', items: [
    'Turns a Strava or Apple Health export into a 30-second film of your year, with real 3D mountains.',
  ] },
];
export const VERSION = RELEASES[0].version;
