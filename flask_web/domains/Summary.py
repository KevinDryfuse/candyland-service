class Summary:
    # Summary reads the log of one game that is over.

    def __init__(self, game):
        self.log = game.get_log()
        self.total_players = game.get_players().get_total_players()
        self.rounds = game.rounds
        self.winning_seat = game.winning_seat

    def get_positions_by_round(self):
        # Return one list for each seat.
        # Item 0 is the start. Item n is the position of the seat after round n.
        positions = [[0] for seat in range(self.total_players)]
        for move in self.log:
            positions[move['seat']].append(move['to'])
        # The game stops at the win. A seat after the winner has no move in the last round.
        for seat_positions in positions:
            if len(seat_positions) <= self.rounds:
                seat_positions.append(seat_positions[-1])
        return positions

    def get_biggest_jump(self):
        # Return the index in the log of the move that gained the most spaces.
        # Return None when no move gained spaces.
        return self.get_biggest_move(1)

    def get_biggest_fall(self):
        # Return the index in the log of the move that lost the most spaces.
        # Return None when no move went back.
        return self.get_biggest_move(-1)

    def get_biggest_move(self, direction):
        biggest = None
        most_spaces = 0
        for index, move in enumerate(self.log):
            spaces = (move['to'] - move['from']) * direction
            # The first move wins a tie.
            if spaces > most_spaces:
                biggest = index
                most_spaces = spaces
        return biggest

    def get_lost_turns(self):
        # Return the number of lost turns for each seat.
        lost_turns = [0] * self.total_players
        for move in self.log:
            if move['skipped']:
                lost_turns[move['seat']] += 1
        return lost_turns

    def get_rounds_in_front(self):
        # Return the number of rounds that each seat ended alone in front.
        rounds_in_front = [0] * self.total_players
        positions = self.get_positions_by_round()
        for round_number in range(1, self.rounds + 1):
            after_round = [seat_positions[round_number] for seat_positions in positions]
            best = max(after_round)
            if after_round.count(best) == 1:
                rounds_in_front[after_round.index(best)] += 1
        return rounds_in_front
