// Includes e rótulos padrão de inscrições (dupla ou atleta individual).

const athleteSelect = { id: true, fullName: true, nickname: true, photoUrl: true };

export const registrationInclude = {
  athlete: { select: athleteSelect },
  pair: { include: { athlete1: { select: athleteSelect }, athlete2: { select: athleteSelect } } },
};

export function registrationAthletes(reg) {
  if (reg.pair) return [reg.pair.athlete1, reg.pair.athlete2];
  if (reg.athlete) return [reg.athlete];
  return [];
}

export function registrationAthleteIds(reg) {
  if (reg.pair) return [reg.pair.athlete1Id ?? reg.pair.athlete1?.id, reg.pair.athlete2Id ?? reg.pair.athlete2?.id];
  if (reg.athleteId) return [reg.athleteId];
  return [];
}

const shortName = (a) => a.nickname || a.fullName;

export function registrationLabel(reg) {
  const athletes = registrationAthletes(reg);
  return athletes.map(shortName).join(' / ');
}

export function presentRegistration(reg) {
  return {
    id: reg.id,
    seed: reg.seed,
    status: reg.status,
    label: registrationLabel(reg),
    athletes: registrationAthletes(reg),
  };
}
