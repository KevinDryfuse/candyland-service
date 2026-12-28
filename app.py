import random
import re

from flask import Flask, jsonify, render_template, redirect, request, url_for
from flask_web.domains.Players import Players


from flask_web.domains.Game import Game
from flask_web.domains.QuickGame import QuickGame
from flask_web.domains.Summary import Summary

app = Flask(__name__)

MIN_PLAYERS = 2
MAX_PLAYERS = 4
MAX_NAME_LENGTH = 20
MAX_SEED = 999999999
MAX_GAMES = 1000000
DEFAULT_GAMES = 100000
# The games page offers these numbers of games.
GAMES_CHOICES = [100, 1000, 10000, 100000, 1000000]
# One request to batch plays this many games at most.
MAX_BATCH = 20000
SEAT_NAMES = ['first', 'second', 'third', 'fourth']
SEAT_LABELS = ['Goes first', 'Second', 'Third', 'Fourth']


def clean_name(name):
    # The URL separates the names with commas.
    # Remove the characters that break that part of the URL.
    name = re.sub(r'[,/\\?#%]', ' ', name)
    return ' '.join(name.split())[:MAX_NAME_LENGTH]


def get_names(players):
    names = [clean_name(name) for name in players.split(',')]
    return [name for name in names if name]


def get_number(value, lowest, highest):
    # Return the number from the URL. Return None when it is not a number from lowest to highest.
    if value is None or re.fullmatch('[0-9]{1,9}', value) is None:
        return None
    number = int(value)
    if not lowest <= number <= highest:
        return None
    return number


def get_seed(value):
    # Return the seed from the URL. Return None when the URL has no valid seed.
    return get_number(value, 1, MAX_SEED)


def get_games(value):
    # Return the number of games to play. A number that is too high becomes MAX_GAMES.
    games = get_number(value, 1, MAX_SEED)
    if games is None:
        return DEFAULT_GAMES
    return min(games, MAX_GAMES)


def get_seat_label(seat, total_players):
    if seat == total_players - 1:
        return 'Goes last'
    return SEAT_LABELS[seat]


def get_how(move):
    # Return what made the move: a skip_ahead space, a character card or a color card.
    if any(hop['kind'] == 'skip_ahead' for hop in move['hops']):
        return 'skip_ahead'
    return move['card']['type']


def get_moment(game, index):
    # Return the facts about one move for the result page. index is the index in the log.
    if index is None:
        return None
    move = game.get_log()[index]
    return {
        'move': index,
        'name': game.get_players().get_player(move['seat']).get_name(),
        'round': move['round'],
        'start': move['from'],
        'end': move['to'],
        'spaces': abs(move['to'] - move['from']),
        'how': get_how(move),
    }


def render_start(names, error=None):
    # Show one field for each seat. The first MIN_PLAYERS seats get default names.
    seats = []
    for seat in range(MAX_PLAYERS):
        if seat < len(names):
            name = names[seat]
        elif seat < MIN_PLAYERS and not names:
            name = 'Player ' + str(seat + 1)
        else:
            name = ''
        seats.append({'number': seat + 1, 'label': SEAT_LABELS[seat], 'name': name})
    return render_template('start.html', seats=seats, error=error, max_name_length=MAX_NAME_LENGTH,
                           default_games=DEFAULT_GAMES)


@app.route('/', methods=["GET"])
@app.route('/CandyLand/', methods=["GET"])
def start():
    # players in the URL fills in the names again.
    names = get_names(request.args.get('players', ''))[:MAX_PLAYERS]
    return render_start(names)


@app.route('/play', methods=["GET"])
def play():
    # The form on the start page sends the names here.
    names = []
    for seat in range(MAX_PLAYERS):
        name = clean_name(request.args.get('player' + str(seat + 1), ''))
        if name:
            names.append(name)
    # A game needs MIN_PLAYERS players. Fill the empty seats with default names.
    while len(names) < MIN_PLAYERS:
        names.append('Player ' + str(len(names) + 1))
    # The second button on the start page sends games. It plays many games.
    if request.args.get('games') is not None:
        return redirect(url_for('more_than_one_game', players=','.join(names),
                                games=get_games(request.args.get('games'))))
    return redirect(url_for('single_game', players=','.join(names)))


# TODO: All the things
@app.route('/CandyLand/<players>', methods=["GET"])
def single_game(players):
    names = get_names(players)
    if not MIN_PLAYERS <= len(names) <= MAX_PLAYERS:
        return render_start(names[:MAX_PLAYERS], 'A game needs 2 to 4 players.'), 400

    seed = get_seed(request.args.get('game'))
    if seed is None:
        # Give the game its own URL. A reload then shows the same game.
        seed = random.randint(1, MAX_SEED)
        return redirect(url_for('single_game', players=','.join(names), game=seed))

    players = Players(','.join(names))
    game = Game(players, seed)
    game.play_game()
    # return "Player " + game.winner.get_name() + " won the game!"

    number_of_spaces = game.board.get_number_of_spaces()
    standings = []
    for seat, player in enumerate(game.get_players()):
        standings.append({
            'seat': seat + 1,
            'name': player.get_name(),
            'position': player.position,
            'percent': round(100 * player.position / number_of_spaces, 1),
            'won': seat == game.winning_seat,
        })

    summary = Summary(game)
    game_data = game.to_dict()
    game_data['positions_by_round'] = summary.get_positions_by_round()

    lost_turns = []
    for seat, turns in enumerate(summary.get_lost_turns()):
        if turns > 0:
            lost_turns.append({'name': names[seat], 'turns': turns})
    lost_turns.sort(key=lambda player: player['turns'], reverse=True)

    # in_front is the seat that ended the most rounds alone in front. The winner wins a tie.
    rounds_in_front = summary.get_rounds_in_front()
    front_seat = max(range(len(names)), key=lambda seat: (rounds_in_front[seat], seat == game.winning_seat))
    in_front = {
        'name': names[front_seat],
        'rounds': rounds_in_front[front_seat],
        'won': front_seat == game.winning_seat,
    }

    # The same seed with the names moved one seat shows that the seat wins, not the player.
    swapped_names = names[-1:] + names[:-1]
    return render_template('game.html',
                           seed=seed,
                           rounds=game.rounds,
                           winner=game.winner.get_name(),
                           seat_name=SEAT_NAMES[game.winning_seat],
                           number_of_spaces=number_of_spaces,
                           standings=standings,
                           game_data=game_data,
                           positions_by_round=game_data['positions_by_round'],
                           biggest_jump=get_moment(game, summary.get_biggest_jump()),
                           biggest_fall=get_moment(game, summary.get_biggest_fall()),
                           lost_turns=lost_turns,
                           in_front=in_front,
                           players=','.join(names),
                           swapped_players=','.join(swapped_names),
                           default_games=DEFAULT_GAMES)


@app.route('/CandyLand/<players>/games', methods=["GET"])
def games_start(players):
    # The form on the games page sends the number of games here.
    return redirect(url_for('more_than_one_game', players=','.join(get_names(players)),
                            games=get_games(request.args.get('games'))))


@app.route('/CandyLand/<players>/games/<games>', methods=["GET"])
def more_than_one_game(players, games):
    names = get_names(players)
    if not MIN_PLAYERS <= len(names) <= MAX_PLAYERS:
        return render_start(names[:MAX_PLAYERS], 'A game needs 2 to 4 players.'), 400

    total_games = get_games(games)
    first_seed = get_seed(request.args.get('first'))
    if str(total_games) != games or first_seed is None or first_seed + total_games - 1 > MAX_SEED:
        # Give the games their own URL. A reload then plays the same games.
        first_seed = random.randint(1, MAX_SEED - total_games + 1)
        return redirect(url_for('more_than_one_game', players=','.join(names), games=total_games, first=first_seed))

    # The server plays no game here. The page asks batch for the games and draws the counts.
    seat_labels = [get_seat_label(seat, len(names)) for seat in range(len(names))]
    games_data = {
        'players': names,
        'seat_labels': seat_labels,
        'games': total_games,
        'first_seed': first_seed,
        'max_batch': MAX_BATCH,
        'batch_url': url_for('batch'),
        'game_url': url_for('single_game', players=','.join(names)),
    }
    return render_template('games.html',
                           games=total_games,
                           first_seed=first_seed,
                           last_seed=first_seed + total_games - 1,
                           choices=GAMES_CHOICES,
                           max_games=MAX_GAMES,
                           max_seed=MAX_SEED,
                           games_data=games_data,
                           players=','.join(names))


@app.route('/batch', methods=["GET"])
def batch():
    # Play one batch of games and return the counts as JSON.
    # Game n of the batch uses the seed first + n.
    total_players = get_number(request.args.get('players'), MIN_PLAYERS, MAX_PLAYERS)
    first_seed = get_seed(request.args.get('first'))
    games = get_number(request.args.get('games'), 1, MAX_BATCH)
    if total_players is None or first_seed is None or games is None or first_seed + games - 1 > MAX_SEED:
        return jsonify({'error': 'batch needs players, first and games.'}), 400
    # Each request gets its own QuickGame. Two requests then never share one rng.
    quick_game = QuickGame()
    # One batch of this size makes play_games yield one time.
    statistics = next(quick_game.play_games(total_players, games, first_seed, games))
    return jsonify(statistics.to_dict())


if __name__ == '__main__':

    # The debugger can run code from the browser. Keep it on this computer.
    app.run(debug=True,
            host='127.0.0.1')

