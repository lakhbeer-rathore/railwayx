const { HttpError } = require("../http");

const berthTypes = ["LOWER", "MIDDLE", "UPPER", "SIDE LOWER", "SIDE UPPER"];

function rankBerths(available, passengers, { preferSameCoach, preferNearby }) {
  const byCoach = Map.groupBy(available, seat => seat.coach_id);
  let winner = [];
  let best = [];
  function consider(candidates) {
    const unused = new Set(candidates);
    const assigned = passengers.map(passenger => {
      if (!passenger.berthPreference) return null;
      const seat = candidates.find(item => unused.has(item) && item.berth_type === passenger.berthPreference);
      unused.delete(seat);
      return seat || null;
    });
    const matches = assigned.filter(Boolean).length;
    const remaining = unused.values();
    const result = assigned.map(seat => seat || remaining.next().value || null);
    const groups = Map.groupBy(result.filter(Boolean), seat => seat.coach_id);
    const span = [...groups.values()].reduce((total, seats) =>
      total + Math.max(...seats.map(seat => seat.rank)) - Math.min(...seats.map(seat => seat.rank)), 0);
    const score = [result.filter(Boolean).length, preferSameCoach ? -groups.size : 0,
      matches, preferNearby ? -span : 0];
    const firstDifference = score.findIndex((value, index) => value !== best[index]);
    if (firstDifference !== -1 && (best.length === 0 || score[firstDifference] > best[firstDifference])) {
      best = score;
      winner = result;
    }
  }

  consider(available);
  for (const seats of byCoach.values()) {
    consider(seats);
    if (preferNearby) {
      for (let start = 0; start + passengers.length <= seats.length; start++) {
        consider(seats.slice(start, start + passengers.length));
      }
    }
  }
  return winner;
}

async function planAutomatic(client, journeyId, trainId, segment, passengers, allocation, allowWaitlist) {
  const { rows: inventory } = await client.query(`
    SELECT s.id, s.berth_type, c.id AS coach_id,
      row_number() OVER (PARTITION BY c.id ORDER BY
        CASE WHEN s.seat_number ~ '^[0-9]{1,9}$' THEN s.seat_number::integer END, s.seat_number, s.id)::integer AS rank,
      NOT EXISTS (
        SELECT 1 FROM booking_passengers p
        WHERE p.journey_id = $1 AND p.seat_id = s.id AND p.seat_assignment_status IN ('HELD', 'CONFIRMED')
          AND p.travel_segment && int4range($4, $5, '[)')
      ) AS available
    FROM coaches c JOIN seats s ON s.coach_id = c.id
    WHERE c.train_id = $2 AND upper(c.coach_class) = $3
    ORDER BY c.coach_number, rank, s.id
  `, [journeyId, trainId, allocation.coachClass, segment.from_sequence, segment.to_sequence]);
  if (!inventory.length) throw new HttpError(404, "Class inventory not found");
  const assigned = rankBerths(inventory.filter(seat => seat.available), passengers, allocation);
  const full = assigned.every(Boolean);
  if (!full && (!allowWaitlist || allocation.allConfirmed)) {
    throw new HttpError(409, "Not enough berths to seat the entire group", "INSUFFICIENT_BERTHS");
  }
  return passengers.map((passenger, index) => {
    const seat = assigned[index];
    const preference = inventory.find(item => item.berth_type === passenger.berthPreference) || inventory[0];
    return { ...passenger, seatId: seat?.id ?? null, requestedSeat: seat ? null : preference.id,
      coachClass: allocation.coachClass, status: full ? "HELD" : seat ? "CONFIRMED" : "WAITLISTED" };
  });
}

module.exports = { berthTypes, rankBerths, planAutomatic };
