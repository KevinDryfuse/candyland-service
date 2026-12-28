import json
import re
import unittest

import app as service
from flask_web.domains.Game import Game
from flask_web.domains.Players import Players
from flask_web.domains.QuickGame import QuickGame
from flask_web.domains.Summary import Summary


class AppTest(unittest.TestCase):

    def setUp(self):
        self.client = service.app.test_client()

    def test_start_shows_the_form(self):
        for url in ('/', '/CandyLand/'):
            response = self.client.get(url)
            self.assertEqual(response.status_code, 200)
            self.assertIn(b'name="player1"', response.data)

    def test_start_fills_in_the_names_from_the_url(self):
        response = self.client.get('/?players=Player A,Player B,Player C')
        self.assertIn(b'value="Player C"', response.data)

    def test_play_redirects_to_single_game(self):
        response = self.client.get('/play?player1=Player A&player2=&player3=Player C&player4=')
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.headers['Location'], '/CandyLand/Player%20A,Player%20C')

    def test_play_fills_empty_seats_with_default_names(self):
        response = self.client.get('/play')
        self.assertEqual(response.headers['Location'], '/CandyLand/Player%201,Player%202')

    def test_clean_name_removes_the_characters_that_break_the_url(self):
        self.assertEqual(service.clean_name('  A/B,C?  D#%  '), 'A B C D')
        self.assertEqual(len(service.clean_name('x' * 50)), service.MAX_NAME_LENGTH)

    def test_single_game_without_a_seed_redirects_to_a_seed(self):
        response = self.client.get('/CandyLand/Player 1,Player 2')
        self.assertEqual(response.status_code, 302)
        self.assertRegex(response.headers['Location'], r'^/CandyLand/Player%201,Player%202\?game=[0-9]+$')

    def test_single_game_ignores_a_seed_that_is_not_valid(self):
        for seed in ('abc', '0', '-5', '12345678901'):
            response = self.client.get('/CandyLand/Player 1,Player 2?game=' + seed)
            self.assertEqual(response.status_code, 302)

    def test_single_game_needs_2_to_4_players(self):
        for players in ('Player 1', 'a,b,c,d,e'):
            response = self.client.get('/CandyLand/' + players + '?game=1')
            self.assertEqual(response.status_code, 400)
            self.assertIn(b'A game needs 2 to 4 players.', response.data)

    def test_same_seed_shows_the_same_game(self):
        first = self.client.get('/CandyLand/Player 1,Player 2,Player 3?game=2024')
        second = self.client.get('/CandyLand/Player 1,Player 2,Player 3?game=2024')
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.data, second.data)

    def test_swapped_seats_give_the_win_to_the_same_seat(self):
        names = ['Player A', 'Player B', 'Player C']
        swapped_names = ['Player C', 'Player A', 'Player B']
        game = Game(Players(','.join(names)), 2024)
        game.play_game()
        first = self.client.get('/CandyLand/' + ','.join(names) + '?game=2024')
        swapped = self.client.get('/CandyLand/' + ','.join(swapped_names) + '?game=2024')
        winner = '<span class="winner">' + names[game.winning_seat] + '</span>'
        swapped_winner = '<span class="winner">' + swapped_names[game.winning_seat] + '</span>'
        self.assertIn(winner.encode(), first.data)
        self.assertIn(swapped_winner.encode(), swapped.data)
        # The page links to the swapped game.
        self.assertIn(b'/CandyLand/Player%20C,Player%20A,Player%20B?game=2024', first.data)

    def test_single_game_gives_the_page_the_replay(self):
        response = self.client.get('/CandyLand/Player 1,Player 2?game=7')
        self.assertIn(b'<script id="game-data" type="application/json">', response.data)
        for name in ('replay.js', 'chart.js'):
            self.assertIn(('/static/js/' + name).encode(), response.data)
            script = self.client.get('/static/js/' + name)
            self.assertEqual(script.status_code, 200)
            script.close()

    def test_single_game_shows_the_summary(self):
        names = ['Player 1', 'Player 2', 'Player 3']
        game = Game(Players(','.join(names)), 2024)
        game.play_game()
        summary = Summary(game)
        page = self.client.get('/CandyLand/' + ','.join(names) + '?game=2024').data.decode()
        # The chart reads positions_by_round from the JSON of the game.
        data = json.loads(re.search('<script id="game-data" type="application/json">(.*?)</script>', page).group(1))
        self.assertEqual(data['positions_by_round'], summary.get_positions_by_round())
        # The table shows one row for the start and one for each round.
        self.assertEqual(page.count('<th scope="row">'), game.rounds + 1)
        self.assertIn('data-move="' + str(summary.get_biggest_jump()) + '"', page)

    def test_single_game_shows_a_game_with_no_fall(self):
        # Find a game where no card sent a player back. The page must show it.
        for seed in range(1, 400):
            game = Game(Players('Player 1,Player 2'), seed)
            game.play_game()
            if Summary(game).get_biggest_fall() is None:
                break
        response = self.client.get('/CandyLand/Player 1,Player 2?game=' + str(seed))
        self.assertEqual(response.status_code, 200)
        self.assertIn(b'Nobody got sent back this game.', response.data)

    def test_play_with_games_redirects_to_more_than_one_game(self):
        response = self.client.get('/play?player1=Player A&player2=Player B&games=100000')
        self.assertEqual(response.status_code, 302)
        self.assertTrue(response.headers['Location'].endswith('/CandyLand/Player%20A,Player%20B/games/100000'))

    def test_more_than_one_game_without_a_first_seed_redirects_to_one(self):
        response = self.client.get('/CandyLand/Player 1,Player 2/games/40')
        self.assertEqual(response.status_code, 302)
        self.assertRegex(response.headers['Location'], r'/games/40\?first=[0-9]+$')

    def test_more_than_one_game_plays_1000000_games_at_most(self):
        response = self.client.get('/CandyLand/Player 1,Player 2/games/5000000')
        self.assertRegex(response.headers['Location'], r'/games/1000000\?first=[0-9]+$')
        # A number that is not valid gives the default number of games.
        for games in ('0', 'lots'):
            response = self.client.get('/CandyLand/Player 1,Player 2/games/' + games)
            self.assertRegex(response.headers['Location'], r'/games/100000\?first=[0-9]+$')

    def test_more_than_one_game_keeps_the_seeds_at_or_below_the_highest_seed(self):
        response = self.client.get('/CandyLand/Player 1,Player 2/games/1000?first=999999999')
        first = int(response.headers['Location'].split('first=')[1])
        self.assertLessEqual(first + 1000 - 1, service.MAX_SEED)

    def test_more_than_one_game_needs_2_to_4_players(self):
        self.assertEqual(self.client.get('/CandyLand/Player 1/games/40').status_code, 400)

    def test_more_than_one_game_gives_the_page_the_games(self):
        page = self.client.get('/CandyLand/Player 1,Player 2,Player 3/games/2000?first=500').data.decode()
        data = json.loads(re.search('<script id="games-data" type="application/json">(.*?)</script>', page).group(1))
        self.assertEqual(data['players'], ['Player 1', 'Player 2', 'Player 3'])
        self.assertEqual(data['seat_labels'], ['Goes first', 'Second', 'Goes last'])
        self.assertEqual(data['games'], 2000)
        self.assertEqual(data['first_seed'], 500)
        self.assertIn('Games 500 to 2,499', page)
        script = self.client.get('/static/js/games.js')
        self.assertEqual(script.status_code, 200)
        script.close()

    def test_games_start_redirects_to_more_than_one_game(self):
        response = self.client.get('/CandyLand/Player 1,Player 2/games?games=250')
        self.assertTrue(response.headers['Location'].endswith('/CandyLand/Player%201,Player%202/games/250'))

    def test_batch_counts_the_same_games_as_quick_game(self):
        counts = self.client.get('/batch?players=3&first=700&games=300').get_json()
        statistics = next(QuickGame().play_games(3, 300, 700, 300))
        self.assertEqual(counts['games'], 300)
        self.assertEqual(counts['wins'], statistics.wins)
        self.assertEqual(sum(games for rounds, games in counts['rounds']), 300)
        self.assertEqual(counts['longest'], statistics.longest)
        self.assertEqual(counts['shortest'], statistics.shortest)

    def test_batches_add_up_to_one_run(self):
        # The page plays a run as batches. Two batches must count the same games as one.
        whole = self.client.get('/batch?players=4&first=1000&games=400').get_json()
        first = self.client.get('/batch?players=4&first=1000&games=150').get_json()
        second = self.client.get('/batch?players=4&first=1150&games=250').get_json()
        wins = [first['wins'][seat] + second['wins'][seat] for seat in range(4)]
        self.assertEqual(wins, whole['wins'])
        self.assertEqual(max(first['longest']['rounds'], second['longest']['rounds']), whole['longest']['rounds'])

    def test_batch_refuses_a_request_that_is_not_valid(self):
        for query in ('players=1&first=1&games=10', 'players=4&first=0&games=10', 'players=4&first=1&games=20001',
                      'players=4&first=1', 'players=4&first=999999999&games=2'):
            self.assertEqual(self.client.get('/batch?' + query).status_code, 400)


if __name__ == '__main__':
    unittest.main()
