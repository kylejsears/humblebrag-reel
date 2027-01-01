# Humblebrag

**Drop in your Strava, Garmin or Apple Health export, or a single race or workout. Get a highlight reel your group chat didn't ask for.**

### [▶ Open Humblebrag](https://humblebrag.kylejsears.com/)

That link is it. It's a web page. No install, no account, free and open source.

![Four beats from the film: flying to a new place, a race card, everywhere the year went, and next year rising behind a ridge](docs/preview.jpg)

## Make your film

**1. Get your data.** Export from Strava, Garmin or Apple Health, whichever you have.

*From Strava:* In a web browser (not the app), sign in at [strava.com/account](https://www.strava.com/account). Under "Download or Delete Your Account", choose **Get Started**, then **Request download**. You are not deleting anything. Strava emails you a link, which can take a few hours.

> **December 2026:** some people's Strava download links are failing with an "AWS Access Key" error. That's a problem at Strava's end. Try again later, or use Garmin or Apple Health.

*From Garmin:* In a web browser (not the app), sign in at [garmin.com/account/datamanagement](https://www.garmin.com/account/datamanagement/). Choose **Export Your Data**, then **Request Data Export**. Stay away from anything about deleting your data or account. Garmin emails you a link, often in a day or two, though it can take up to 30 days. Don't unzip the file.

> **Can't wait for Garmin?** In Garmin Connect in a web browser, open an activity, choose the gear, then **Export Original** (it may say Export File). Do that for each activity you want, and drop all those files on the page together.

*From Apple Health (best with an Apple Watch):* on your iPhone, open **Health**, tap your picture, scroll down and tap **Export All Health Data**. Send the file to your computer. Garmin and some other watches don't pass their maps to Apple Health, so for those use Strava or the Garmin steps above.

*Just one race or workout?* You don't need the whole export. On [strava.com](https://www.strava.com/) in a web browser (not the app), open your activity, choose the **…** menu, then **Export GPX** ([Strava's guide](https://support.strava.com/hc/en-us/articles/216918437-Exporting-your-Activity)). A GPX, FIT or TCX file from anywhere else works too.

**2. Open [Humblebrag](https://humblebrag.kylejsears.com/)** and drop in the file. For the best experience, use a computer.

**3. Choose Year, Race or Workout** at the top. Your film is built straight away, and you edit beside it.

*Year:* Choose a length (20, 30 or 45 seconds, or a minute) and what to show off: races, travel, distance, climbing, time, or how often you showed up. Type your official times and placings on the race bibs, leave out any race you'd rather forget, rename or leave out the places you travelled to, pick the colours, and add next year's races if you have any planned, or leave next year off the end.

*Race or Workout:* Pick which one, and 15, 20 or 30 seconds. The film follows your route over the mountains, stops for whatever you want to show off, and ends on a race bib or your totals. Fix the title, time and placing if you need to. Under **Show off**, pick from total climbing, biggest climb, average pace, fastest mile or kilometre, and heart rate. The place is only named if it's away from home, or if you type it in.

Want to be in it? Under **Background**, choose **My video** and pick a clip of at least 6 seconds. Your route, numbers and bib go on top. Choose where it starts and whether to keep its sound. Sideways videos are cropped to fit. This also works for workouts with no route, like weights.

A small Humblebrag line sits at the bottom of every film, and you can turn it off.

**4. Choose "Save video".** Post it anywhere that takes vertical video, and add audio there. **Save cover picture** gives you a still to use as the cover. Share this tool with your friends so they can be as cool as you are.

No file yet? Choose **Try it with a made-up athlete** on the page.

## Is my data safe?

- Your activities are read on your own device. They are never uploaded, and nobody running this project can see them.
- An Apple Health export holds your full medical history, not just workouts, and a Garmin export holds sleep, heart rate and other health records. The page skips past everything except workouts. Don't send those files to anyone, including an AI assistant, your private health data is in them.
- Your heart rate is only shown in a race or workout film if you choose it, and you choose again each time you load an export.
- **Hide where I live** is on by default. It leaves a blank circle around places you often start or finish, and trims both ends of every route. The film then calls your home area "Home" and never names the town, unless you type a name yourself. Places you travelled to are named, so leave out any you'd rather keep to yourself.
- **Featured races keep their full ends.** If a race starts at your door, don't feature it.
- With only an activity or two, the page can't tell where you live. So it blanks both the start and the finish, races included.
- To draw the mountains, the page downloads public elevation maps from Amazon's servers. Amazon can see which general areas were requested, but not your routes.
- Your own video is never uploaded either, and the location saved inside it is left out of the film. But the picture itself can show your street, your house or other people.
- Watch your film once before you post it. You know your neighbourhood better than the page does.

## Something isn't working

| What you see | What to do |
|---|---|
| "That file isn't a complete zip" | Get a fresh copy from the email Strava or Garmin sent you, or from your iPhone. Don't open it first. |
| Your Mac turned the zip into a folder | Choose **It's a folder, not a zip** and pick that folder. |
| The land is flat | The mountain maps didn't download. Turn off any ad blocker for the page, then choose **Try again** under the film. |
| "This browser can't save video" | Use an up-to-date Chrome, Edge or Safari on a computer. |
| Apple Health shows workouts but no routes | Your watch or app doesn't share maps with Apple Health. Use Strava or Garmin instead. |
| A HYROX or other fitness race shows hills instead of a race floor | Put HYROX in the name on its bib. |
| A race is missing | Use **Add another activity** under the race bibs. In a Race film, every activity is in the menu. |
| No clock, splits or climbing in a Race or Workout film | The file doesn't hold times or heights. Export the original file, or a GPX, from where you recorded it. |
| My GPX file says there are no activities | It's probably a planned route, which has no times. Export the activity itself. |
| The finish time looks wrong | Your watch may have kept running after the line. Type your official time over it. |
| "This browser can't read that video" | Use an up-to-date Chrome or Safari. On an iPhone, you can also choose **Settings**, **Camera**, **Formats**, **Most Compatible** before you film. |
| Saving is slow | Keep the tab open and in front. Older computers take several minutes. |

Still stuck? [Ask an AI assistant](docs/help-with-ai.md). There are messages there ready to copy.

## Change it

You can make your own version with different colours, wording or timing, even if you've never written code. See [Make your own version](docs/make-your-own-version.md).

**Working on the code?** [AGENTS.md](AGENTS.md) explains how it's built, where everything is and the rules to follow. It's written for AI assistants, but it's the best guide for people too.

## About this page

You're on GitHub, a site where people share the inner workings of software. Everything listed above this text is the source code. You don't need any of it to make a film.

Free to use, change and share under the [MIT licence](LICENSE). [Credits](CREDITS.md). Not affiliated with or endorsed by Strava, Garmin or Apple.
