class Statistics:
    # Statistics counts the results of many games.

    def __init__(self, total_players):
        self.total_players = total_players
        self.games = 0
        # wins[seat] is the number of games that seat won. Seat 0 goes first.
        self.wins = [0] * total_players
        # rounds[n] is the number of games that ended in round n.
        self.rounds = {}
        # longest and shortest keep the seed. The seed replays that game.
        self.longest = None
        self.shortest = None

    def add_game(self, seed, seat, rounds):
        self.games += 1
        self.wins[seat] += 1
        self.rounds[rounds] = self.rounds.get(rounds, 0) + 1
        if self.longest is None or rounds > self.longest['rounds']:
            self.longest = {'rounds': rounds, 'seed': seed}
        if self.shortest is None or rounds < self.shortest['rounds']:
            self.shortest = {'rounds': rounds, 'seed': seed}

    def get_median_rounds(self):
        # Half of the games ended in this round or sooner.
        if self.games == 0:
            return None
        games = 0
        for rounds in sorted(self.rounds):
            games += self.rounds[rounds]
            if games >= self.games / 2:
                return rounds

    def to_dict(self):
        return {
            'total_players': self.total_players,
            'games': self.games,
            'wins': self.wins,
            'rounds': sorted(self.rounds.items()),
            'median_rounds': self.get_median_rounds(),
            'longest': self.longest,
            'shortest': self.shortest,
        }
