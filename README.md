# CandyLand-Service
Get the game over instantly.

Nobody makes a choice in Candy Land. The cards decide all of it. So this plays the whole game for you: one game with a replay, or a million games with charts.

This is a simulator of the game. It has none of the game's artwork or characters.

## Run it

The quick way is Docker:

```
docker compose up --build
```

Then open http://127.0.0.1:5000/. Press Ctrl+C to stop it.

Add `-d` to run it in the background. Then `docker compose down` stops it.

Run the same command again after you change the code. The container holds a copy of the code from the last build.

### Without Docker

You need Python 3.

```
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
.venv\Scripts\python -m flask --app app run
```

Then open http://127.0.0.1:5000/.

On macOS or Linux, use `.venv/bin/` in place of `.venv\Scripts\`.

## What it does

- **One game.** Type two to four names and hit Play. You get the winner right away, a replay of every card on the track, a chart of the race and the numbers that decided it.
- **Same cards, swap seats.** Deals the exact same cards with everybody moved over one seat. The same seat wins.
- **Many games.** Plays up to 1,000,000 games. Two charts fill in while it plays: who wins by seat, and how long a game lasts.

Every game has a number. The same number with the same number of players replays the same game.

## The rules it plays

- A color card moves you to the next space of that color. A double moves you to the second one.
- A picture card sends you to that picture space, forward or back.
- A shortcut or a lose-a-turn space counts only where your move ends.
- You take no card on a lost turn.
- You win when your card has no space of its color left ahead of you.

## Tests

```
.venv\Scripts\python -m unittest discover
```

## Where things are

- `app.py`: the Flask routes.
- `flask_web/domains`: the game. `Game` plays one game and logs every move. `QuickGame` plays the same rules fast for the big counts.
- `templates` and `static`: the pages. Plain HTML, CSS and JavaScript, with no build step.
- `Dockerfile` and `docker-compose.yml`: the container. It runs the app on gunicorn with Python 3.14.

The font is Montserrat, under the SIL Open Font License. See `static/fonts/OFL.txt`.
