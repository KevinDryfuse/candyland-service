from flask_web.domains.Board import Board
from flask_web.domains.Deck import Deck
from flask_web.enums.ColorCount import ColorCount
from flask_web.enums.Type import Type
import random
import sys


class Game:

    def __init__(self, players, seed=None):
        # The seed sets the order of the cards.
        # The same seed and the same number of players replay the same game.
        if seed is None:
            seed = random.randrange(1, 1000000000)
        self.seed = seed
        self.players = players
        # Every game starts with all players at position 0.
        self.players.reset()
        # Seed the deck with text. Python hashes a text seed with SHA-512.
        # Seeds 1, 2 and 3 then give unrelated card orders.
        self.deck = Deck(random.Random(str(seed)))
        self.board = Board()
        # turn is the round number. Every player takes one card in a round.
        self.turn = 1
        self.there_is_a_winner = False
        self.winner = None
        self.winning_seat = None
        self.rounds = None
        # The log holds one move for each card taken.
        self.log = []

    def get_players(self):
        return self.players

    def get_log(self):
        return self.log

    def to_dict(self):
        # The page draws the replay from this.
        return {
            'seed': self.seed,
            'players': [player.get_name() for player in self.players.players],
            'rounds': self.rounds,
            'winning_seat': self.winning_seat,
            'spaces': [space.to_dict() for space in self.board.spaces],
            'log': self.log,
        }

    def start_move(self, seat, player, card):
        # Add a move to the log. play_game fills in the result.
        move = {
            'round': self.turn,
            'seat': seat,
            'card': self.get_card_log(card),
            'from': player.position,
            'to': player.position,
            # A hop is one part of a move: a walk, a skip_ahead or a jump to a character space.
            'hops': [],
            # skipped: the player lost this turn and took no card.
            'skipped': False,
            # lose_a_turn: the move set lose_a_turn_flag for the next turn.
            'lose_a_turn': False,
            'win': False,
        }
        self.log.append(move)
        return move

    def get_card_log(self, card):
        if card is None:
            return None
        if card.card_type == Type.character:
            # position is the space that the card sends the player to.
            return {'type': card.card_type.value,
                    'position': self.board.get_character_position(card.character)}
        if card.color_count == ColorCount.double:
            count = 2
        else:
            count = 1
        return {'type': card.card_type.value, 'color': card.color.value, 'count': count}

    def add_hop(self, move, kind, hop_from, hop_to):
        move['hops'].append({'kind': kind, 'from': hop_from, 'to': hop_to})

    def play_game(self):

        player_iterator = 0

        # TODO: Make this WAAAAAY cleaner
        while player_iterator <= (self.players.get_total_players() - 1):
            player = self.players.get_player(player_iterator)

            if player.get_lose_a_turn_flag():
                # print('Player ' + player.name + ' has lost this turn!', file=sys.stderr)
                # The player takes no card on a lost turn.
                move = self.start_move(player_iterator, player, None)
                move['skipped'] = True
                player.set_lose_a_turn_flag(False)
            else:
                card = self.deck.take()
                move = self.start_move(player_iterator, player, card)

                # print('Player ' + player.name + ' is on turn number ' + str(
                #     self.turn) + ' and took card ' + card.get_card_info(), file=sys.stderr)
                # print('Starting from position ' + str(player.position) + ' which is ' + self.board.get_space(
                #     player.position).get_space_info(), file=sys.stderr)
                # print('There are ' + str(
                #     self.board.get_number_of_spaces() - player.position) + ' spaces remaining until this player wins!',
                #       file=sys.stderr)

                if card.card_type == Type.character:
                    player.set_position(0)

                if card.color_count == ColorCount.double:
                    moves_remaining = 1
                else:
                    moves_remaining = 0

                while player.position <= self.board.get_number_of_spaces():
                    player.set_position(player.position + 1)
                    # print('There are ' + str(
                    #     self.board.get_number_of_spaces() - player.position) + ' spaces remaining until this player wins!',
                    #       file=sys.stderr)
                    if player.position >= self.board.get_number_of_spaces():
                        # print('PLAYER ' + player.name + ' HAS WON!', file=sys.stderr)
                        self.add_hop(move, 'walk', move['from'], player.position)
                        move['win'] = True
                        self.there_is_a_winner = True
                        player.add_victory()
                        self.winner = player
                        self.winning_seat = player_iterator
                        self.rounds = self.turn
                        break

                    space = self.board.get_space(player.position)

                    if card.card_type == Type.color:
                        if (space.space_type == Type.color) & (space.color == card.color):
                            # print('Player ' + player.name + ' has landed on space ' + space.color.name + '!',
                            #       file=sys.stderr)
                            if moves_remaining == 0:
                                # The move ends on this space.
                                # skip_ahead and lose_a_turn count only where the move ends.
                                self.add_hop(move, 'walk', move['from'], player.position)
                                if (space.skip_ahead != None):
                                    skip_to = (player.position + space.skip_ahead)
                                    # print('Player ' + player.name + ' is skipping to space ' + str(skip_to) + '!',
                                    #       file=sys.stderr)
                                    self.add_hop(move, 'skip_ahead', player.position, skip_to)
                                    player.set_position(skip_to)
                                if (space.lose_a_turn):
                                    # print('Player ' + player.name + ' has lost a turn!', file=sys.stderr)
                                    move['lose_a_turn'] = True
                                    player.set_lose_a_turn_flag(True)
                                break

                            # A double card passes the first space of its color.
                            moves_remaining = 0
                            # print('Player ' + player.name + ' thinks moving twice is twice as nice!', file=sys.stderr)

                    elif card.card_type == Type.character:
                        if (space.space_type == Type.character) & (space.character == card.character):
                            # print('Player ' + player.name + ' has landed on space ' + space.character.name + '!',
                            #       file=sys.stderr)
                            self.add_hop(move, 'character', move['from'], player.position)
                            break

                move['to'] = player.position

            player_iterator += 1
            if player_iterator > (self.players.get_total_players() - 1):
                self.turn += 1
                player_iterator = 0
            if self.there_is_a_winner:
                for player in self.players:
                    player.set_lose_a_turn_flag(False)
                break
