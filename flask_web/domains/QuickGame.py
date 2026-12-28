import random

from flask_web.domains.Board import Board
from flask_web.domains.Deck import Deck
from flask_web.domains.Statistics import Statistics
from flask_web.enums.Color import Color
from flask_web.enums.ColorCount import ColorCount
from flask_web.enums.Type import Type


class QuickGame:
    # QuickGame plays by the same rules as Game. It keeps no log.
    # Use it to count the results of many games.
    # The same seed gives the same winner and the same rounds as Game.
    # tests/test_engine.py checks that.

    def __init__(self):
        board = Board()
        self.number_of_spaces = board.get_number_of_spaces()
        self.skip_ahead = [space.skip_ahead or 0 for space in board.spaces]
        self.lose_a_turn = [space.lose_a_turn for space in board.spaces]

        # next_space[color][position] is the next space of that color after position.
        # The value is number_of_spaces when no space of that color is left.
        next_space = {}
        for color in Color:
            if color == Color.none:
                continue
            row = [self.number_of_spaces] * (self.number_of_spaces + 1)
            for position in range(self.number_of_spaces - 2, -1, -1):
                space = board.get_space(position + 1)
                if (space.space_type == Type.color) & (space.color == color):
                    row[position] = position + 1
                else:
                    row[position] = row[position + 1]
            next_space[color] = row

        # Each card is (row of next_space, position of the character space, count).
        # The cards keep the order of Deck.build. The same seed then shuffles them the same way.
        deck = Deck()
        deck.build()
        self.cards = []
        for card in deck.get_cards():
            if card.card_type == Type.character:
                self.cards.append((None, board.get_character_position(card.character), 0))
            elif card.color_count == ColorCount.double:
                self.cards.append((next_space[card.color], 0, 2))
            else:
                self.cards.append((next_space[card.color], 0, 1))

        self.rng = random.Random()

    def play(self, total_players, seed):
        # Play one game. Return the seat of the winner and the number of rounds.
        number_of_spaces = self.number_of_spaces
        skip_ahead = self.skip_ahead
        lose_a_turn = self.lose_a_turn
        rng = self.rng
        # Seed with text, as Game does.
        rng.seed(str(seed))

        positions = [0] * total_players
        lose_a_turn_flags = [False] * total_players
        deck = []
        turn = 1
        seat = 0

        while True:
            if lose_a_turn_flags[seat]:
                # The player takes no card on a lost turn.
                lose_a_turn_flags[seat] = False
            else:
                if not deck:
                    # Reverse the deck. pop() then takes cards in the order of Deck.take.
                    deck = self.cards[:]
                    rng.shuffle(deck)
                    deck.reverse()
                row, character_position, count = deck.pop()

                if row is None:
                    positions[seat] = character_position
                else:
                    position = positions[seat]
                    while count:
                        position = row[position]
                        if position >= number_of_spaces:
                            return seat, turn
                        count -= 1
                    # skip_ahead and lose_a_turn count only where the move ends.
                    if lose_a_turn[position]:
                        lose_a_turn_flags[seat] = True
                    positions[seat] = position + skip_ahead[position]

            seat += 1
            if seat == total_players:
                seat = 0
                turn += 1

    def play_games(self, total_players, games, first_seed=None, batch=10000):
        # Play many games. Game n uses the seed first_seed + n.
        # Yield the Statistics after each batch. The caller can then show progress.
        if first_seed is None:
            first_seed = random.randrange(1, 1000000000)
        statistics = Statistics(total_players)
        played = 0
        while played < games:
            stop = min(played + batch, games)
            for seed in range(first_seed + played, first_seed + stop):
                seat, rounds = self.play(total_players, seed)
                statistics.add_game(seed, seat, rounds)
            played = stop
            yield statistics
