import json
import unittest

from flask_web.domains.Board import Board
from flask_web.domains.Deck import Deck
from flask_web.domains.Game import Game
from flask_web.domains.Players import Players
from flask_web.domains.QuickGame import QuickGame
from flask_web.domains.Statistics import Statistics
from flask_web.domains.Summary import Summary
from flask_web.enums.Character import Character

NAMES = ['Player 1', 'Player 2', 'Player 3', 'Player 4']


def play(total_players, seed):
    players = Players(','.join(NAMES[:total_players]))
    game = Game(players, seed)
    game.play_game()
    return game


class DeckTest(unittest.TestCase):

    def test_build_makes_64_cards(self):
        deck = Deck()
        deck.build()
        self.assertEqual(deck.number_of_cards(), 64)


class GameTest(unittest.TestCase):

    def test_every_game_starts_at_position_0(self):
        # more_than_one_game plays many games with one Players object.
        players = Players(','.join(NAMES))
        for seed in range(1, 201):
            game = Game(players, seed)
            for player in players:
                self.assertEqual(player.position, 0)
                self.assertFalse(player.get_lose_a_turn_flag())
            game.play_game()
            for move in game.get_log()[:4]:
                self.assertEqual(move['from'], 0)
        self.assertEqual(sum(player.victory_count for player in players), 200)

    def test_same_seed_replays_same_game(self):
        for total_players in (2, 3, 4):
            first = play(total_players, 12345)
            second = play(total_players, 12345)
            self.assertEqual(first.get_log(), second.get_log())

    def test_log_follows_every_player(self):
        number_of_spaces = Board().get_number_of_spaces()
        for seed in range(1, 301):
            total_players = 2 + seed % 3
            game = play(total_players, seed)
            log = game.get_log()
            positions = [0] * total_players
            for index, move in enumerate(log):
                self.assertEqual(move['seat'], index % total_players)
                self.assertEqual(move['round'], index // total_players + 1)
                self.assertEqual(move['from'], positions[move['seat']])
                if move['skipped']:
                    self.assertEqual(move['hops'], [])
                    self.assertEqual(move['to'], move['from'])
                else:
                    # The hops join end to end, from move['from'] to move['to'].
                    position = move['from']
                    for hop in move['hops']:
                        self.assertEqual(hop['from'], position)
                        position = hop['to']
                    self.assertEqual(position, move['to'])
                positions[move['seat']] = move['to']
            # Only the last move wins.
            self.assertEqual([move['win'] for move in log].count(True), 1)
            self.assertTrue(log[-1]['win'])
            self.assertEqual(log[-1]['to'], number_of_spaces)
            self.assertEqual(log[-1]['seat'], game.winning_seat)
            self.assertEqual(log[-1]['round'], game.rounds)

    def test_to_dict_gives_the_page_the_whole_game(self):
        game = play(3, 2024)
        data = game.to_dict()
        self.assertEqual(data['players'], NAMES[:3])
        self.assertEqual(data['seed'], 2024)
        self.assertEqual(data['rounds'], game.rounds)
        self.assertEqual(data['winning_seat'], game.winning_seat)
        self.assertEqual(len(data['spaces']), game.board.get_number_of_spaces())
        self.assertEqual(data['log'], game.get_log())
        # The page shows a character space as a plain shape. The names stay out.
        text = json.dumps(data)
        for character in Character:
            if character != Character.none:
                self.assertNotIn(character.value, text)

    def test_skipped_move_follows_lose_a_turn(self):
        for seed in range(1, 301):
            game = play(4, seed)
            lose_a_turn = [False] * 4
            for move in game.get_log():
                self.assertEqual(move['skipped'], lose_a_turn[move['seat']])
                # The player takes no card on a lost turn.
                self.assertEqual(move['card'] is None, move['skipped'])
                lose_a_turn[move['seat']] = move['lose_a_turn']

    def test_special_spaces_count_where_the_move_ends(self):
        board = Board()
        skip_aheads = 0
        lost_turns = 0
        for seed in range(1, 1001):
            game = play(4, seed)
            for move in game.get_log():
                if move['skipped'] or move['win'] or move['card']['type'] != 'color':
                    continue
                # The walk ends on the space that the card names.
                walk = move['hops'][0]
                self.assertEqual(walk['kind'], 'walk')
                space = board.get_space(walk['to'])
                self.assertEqual(space.color.value, move['card']['color'])
                # A single card passes no space of its color. A double card passes one.
                passed = [position for position in range(walk['from'] + 1, walk['to'])
                          if board.get_space(position).color.value == move['card']['color']]
                self.assertEqual(len(passed), move['card']['count'] - 1)
                # Only the space at the end of the walk sets lose_a_turn or skip_ahead.
                self.assertEqual(move['lose_a_turn'], space.lose_a_turn)
                if space.skip_ahead is None:
                    self.assertEqual(len(move['hops']), 1)
                else:
                    self.assertEqual(move['hops'][1],
                                     {'kind': 'skip_ahead', 'from': walk['to'], 'to': walk['to'] + space.skip_ahead})
                    skip_aheads += 1
                lost_turns += move['lose_a_turn']
        # The 1000 games must cover both kinds of special space.
        self.assertGreater(skip_aheads, 0)
        self.assertGreater(lost_turns, 0)


class SummaryTest(unittest.TestCase):

    def test_positions_by_round_follow_the_log(self):
        for seed in range(1, 101):
            game = play(4, seed)
            positions = Summary(game).get_positions_by_round()
            for seat, player in enumerate(game.get_players().players):
                # One position for the start and one for each round.
                self.assertEqual(len(positions[seat]), game.rounds + 1)
                self.assertEqual(positions[seat][0], 0)
                self.assertEqual(positions[seat][-1], player.position)
            for move in game.get_log():
                self.assertEqual(positions[move['seat']][move['round']], move['to'])
                self.assertEqual(positions[move['seat']][move['round'] - 1], move['from'])

    def test_biggest_jump_and_biggest_fall_are_the_extremes(self):
        for seed in range(1, 101):
            game = play(4, seed)
            summary = Summary(game)
            changes = [move['to'] - move['from'] for move in game.get_log()]
            # Every game has a jump. The winner walks to the finish.
            self.assertEqual(changes[summary.get_biggest_jump()], max(changes))
            fall = summary.get_biggest_fall()
            if min(changes) < 0:
                self.assertEqual(changes[fall], min(changes))
                self.assertEqual(game.get_log()[fall]['card']['type'], 'character')
            else:
                self.assertIsNone(fall)

    def test_lost_turns_count_the_skipped_moves(self):
        total = 0
        for seed in range(1, 101):
            game = play(4, seed)
            lost_turns = Summary(game).get_lost_turns()
            skipped = [move['seat'] for move in game.get_log() if move['skipped']]
            self.assertEqual(sum(lost_turns), len(skipped))
            for seat in range(4):
                self.assertEqual(lost_turns[seat], skipped.count(seat))
            total += len(skipped)
        self.assertGreater(total, 0)

    def test_rounds_in_front_count_one_seat_for_each_round_at_most(self):
        for seed in range(1, 101):
            game = play(3, seed)
            rounds_in_front = Summary(game).get_rounds_in_front()
            self.assertLessEqual(sum(rounds_in_front), game.rounds)
            # The winner ends the last round alone in front.
            self.assertGreaterEqual(rounds_in_front[game.winning_seat], 1)


class QuickGameTest(unittest.TestCase):

    def test_play_agrees_with_game(self):
        quick_game = QuickGame()
        for seed in range(1, 3001):
            total_players = 2 + seed % 3
            game = play(total_players, seed)
            self.assertEqual(quick_game.play(total_players, seed), (game.winning_seat, game.rounds))

    def test_play_games_counts_every_game(self):
        statistics = None
        batches = 0
        for statistics in QuickGame().play_games(4, 2500, first_seed=1, batch=1000):
            batches += 1
        self.assertEqual(batches, 3)
        self.assertEqual(statistics.games, 2500)
        self.assertEqual(sum(statistics.wins), 2500)
        self.assertEqual(sum(statistics.rounds.values()), 2500)
        # The seed of the longest game replays that game.
        longest = statistics.longest
        self.assertEqual(play(4, longest['seed']).rounds, longest['rounds'])
        self.assertEqual(longest['rounds'], max(statistics.rounds))
        self.assertEqual(statistics.shortest['rounds'], min(statistics.rounds))


class StatisticsTest(unittest.TestCase):

    def test_get_median_rounds(self):
        statistics = Statistics(2)
        for seed, rounds in enumerate([5, 9, 9, 12, 30]):
            statistics.add_game(seed, 0, rounds)
        self.assertEqual(statistics.get_median_rounds(), 9)
        self.assertEqual(statistics.wins, [5, 0])


if __name__ == '__main__':
    unittest.main()
