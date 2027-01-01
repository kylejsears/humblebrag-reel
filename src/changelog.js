// What changed and when, newest first. The page shows this under "What's new", and the first entry is
// the current version. Write for people making films: what they can now do, in plain words.
export const RELEASES = [
  { version: '1.7', date: '2027-01-01', title: 'Show off what you like', items: [
    'Choose what a race or workout film shows off: total climbing, your biggest climb, average pace, your fastest mile or kilometre, or your heart rate. Longer films fit up to three.',
    'Save a cover picture to go with your film. It\'s a still of your race bib or your totals.',
    'The line at the bottom of films is now just the name. The web address fades in at the end.',
  ] },
  { version: '1.6', date: '2026-12-31', title: 'Your own video', items: [
    'Put your own video behind a race or workout film, with your route, numbers and race bib on top. Choose "My video" under Background.',
    'Pick where the video starts, and whether to keep its sound.',
    'Workouts without a route, like weights or a treadmill, can now be films too.',
    'The Humblebrag line sits on the left, with the web address on the right.',
  ] },
  { version: '1.5', date: '2026-12-31', title: 'One race or workout', items: [
    'Make a film of a single race or workout, 15 to 30 seconds long. Choose Race or Workout at the top of the page.',
    'Follow your route over the mountains while the distance, time and climbing count up, then see your fastest split or biggest climb.',
    'Bring just one activity as a GPX, FIT or TCX file. You no longer need your whole export.',
  ] },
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
