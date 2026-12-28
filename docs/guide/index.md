# User guide

The features are documented here as they land.

![The library](/screenshots/library.png)

## Keyboard

Press `?` to list the shortcuts and `/` to search.

## First start

On a new installation with no server yet, Unifiarr opens an assistant: it connects your Sonarr, Radarr, Prowlarr, Bazarr and Jellyfin, then points to what comes next. It can be skipped, and everything it does is also under **Settings → Servers**.

## Instance status

After signing in, **System status** shows every configured instance: whether it answers, its own health warnings, and whether live updates are connected. An instance that does not answer is named in a banner on every page; the others keep working. **Details** gives its version and API version.

[Settings and System](settings.md), [TRaSH Guides profiles](trash.md), [Subtitles](subtitles.md) and [Media cleanup](cleanup.md) have their own pages.

## Appearance and language

The theme follows your system, or can be set to light or dark in the header. The interface uses your browser language when a translation exists, and English otherwise; the header lets you choose another one, kept in the browser. Translations are made on Crowdin.

## Library

The home page lists the series and movies of every Sonarr and Radarr instance. A title held by several instances appears once, with one line per instance giving its state.

Search by title; sort by title, year, date added or size; filter by type, instance or state. Choose posters, overview or table. The view and filters are remembered in the browser. Sorted by title, the letters above the list jump to their first title.

### Custom filters

**Custom filters** saves sets of conditions on the title, year, status, genre, tag, quality profile, size, date added, monitoring or missing files, then **Filter** applies one. Every condition of a filter must hold. Conditions on tags, profile, size, date and state are judged instance by instance. The filters are Unifiarr's own, kept in its database: those saved in Sonarr or Radarr are not read.

![Building a custom filter](/screenshots/filters.png)

## Series

Selecting a series opens its page on that instance: summary, path, and its seasons, latest first, with the air date, monitoring and file of every episode.

![A series](/screenshots/series.png)

## Movies

Selecting a movie opens its page on that instance: summary, path, files, extra files, cast, crew and alternative titles.

## Calendar

Episodes and movie releases (cinema, digital, physical) of every instance, as agenda, day, week, month or forecast. The same episode or release on two instances is shown once, with a line and a link for each. Unmonitored ones are hidden unless asked for. The [iCal feed](#ical-feed) subscribes another calendar to them.

![The calendar](/screenshots/calendar.png)

## Collections

The movie collections of each Radarr, with the movies already in the library and those missing. They are [edited](#editing) from there.

## Monitoring and searches

From the page of a title, change its monitoring (or that of a season or episode), refresh and scan it, or search for it. The calendar searches what is missing in the period shown, and the library and calendar can synchronise the RSS feeds. Each action goes to the instance concerned.

## Adding titles

**Add** searches series and movies through every instance at once. On a result, choose the instance, then the quality profile, root folder and what to monitor. A movie missing from a collection links to this search.

![Adding a title](/screenshots/add.png)

Root folders are listed, added and removed under **Settings**. Removing one deletes nothing from the disk.

## Importing a library

Under **Settings**, **Import library** on a root folder lists the folders that no title uses, with what each one seems to be. Tick the folders, pick the right match and the options, then import them. Files stay where they are.

## Discover

The movies each Radarr recommends, those trending or popular, and those of its lists. Select some to add them, or to exclude them so that lists never add them. Their posters are loaded from TMDB, as Radarr does.

## Wanted

The episodes and movies of one instance that are missing, or below the quality cutoff of their profile. Search some or all of them, and change their monitoring.

## Deleting

The page of a series or a movie has a **Delete** button. It asks for confirmation, keeps the files
on disk unless **Delete files** is checked, and can add the title to the import exclusions. A single
episode or movie file can also be deleted, after a confirmation.

## Interactive search

The page of a series offers an **Interactive search** for a season or an episode, the page of a
movie one for the movie. It lists what the indexers offer, with the warnings of the application,
and downloads the release you choose. A release the application cannot map asks for confirmation.

Some indexers put their API key in the identifier of a release. The browser then only receives a
substitute, which Unifiarr turns back into the identifier when you download the release.

## Files

**Manage files**, on the page of a series or a movie, corrects the quality, languages, release group,
edition and indexer flags of one or several files, and deletes the selected ones after a
confirmation. **Rename files** shows the new names the settings of the application would give before
renaming the files you keep checked.

## iCal feed

**iCal feed**, on the calendar page, creates a link that another calendar application can subscribe
to. It joins the feeds of every instance; an event announced by two instances is listed once. The
link carries a token of Unifiarr that only reads this calendar, never an instance key. It is shown
once: replacing or disabling it cuts off whoever uses the old one. If an instance cannot be reached,
the feed answers with an error, so that calendar applications keep the events they have.

## Editing several titles

**Edit several**, on the library page, works on one instance at a time. It changes the monitoring,
quality profile, series type or minimum availability, root folder and tags of the selected titles,
applies a season monitoring choice, updates them, renames their files and deletes them. Deleting
asks for confirmation and keeps the files unless **Delete files** is checked.

## Editing

**Edit** on the page of a title changes its quality profile, tags, type or availability, and its folder. Choosing a root folder moves it there under the name the instance gives it; files only follow when **Move the files** is ticked. Collections are edited several at once, and can be refreshed.
