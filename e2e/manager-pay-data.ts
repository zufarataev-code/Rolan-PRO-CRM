// Fictional projects for the manager pay screens (#manager-pay): round sizes, made-up names.
export const PAY_FILM_ID = 'e2epay-solar';
export const PAY_CLIENT_ID = 'e2epay-client';

export const PAY_FILM = {id: PAY_FILM_ID, category: 'solar', brand: 'QA', model: 'Solar 20', retailPerSqft: 12, costPerSqft: 3};

/** A finished project takes its film cost from a priced roll in the warehouse, not from the catalog. */
export const PAY_ROLL = {
  id: 'e2epay-roll', catalogId: PAY_FILM_ID, widthMm: 1524, originalLengthM: 400, remainingLengthM: 400,
  costTotal: 19685, dateReceived: '2026-01-10', status: 'in_stock',
};
/** The list price the discount is counted from: $12 per sq ft. */
export const PAY_OFFERING = {id: 'e2epay-offering', direction: 'solar_film', name: 'QA Солнцезащитная', unit: 'sqft', pricePerSqft: 12, active: true};

/** A film with no priced roll: a finished project with it has no film cost, so its percent waits for the owner. */
export const PAY_FILM_NO_STOCK = {...PAY_FILM, id: 'e2epay-nostock', model: 'Solar 35'};

type Options = {
  id: string; number: string; managerId: string; installerId: string; status: string; qty: number;
  closedAt?: string; price?: number; expenses?: Record<string, unknown>[]; noFilm?: boolean;
};

/** One project of `qty` windows 5 × 10 ft (50 sq ft each). */
export function payProject(input: Options) {
  const at = input.closedAt || new Date().toISOString();
  return {
    id: input.id, number: input.number, clientId: PAY_CLIENT_ID, managerId: input.managerId, installerIds: [input.installerId],
    status: input.status, createdAt: at, complexity: 'standard', serviceType: 'solar_film',
    ...(input.closedAt ? {paidAt: at, installationDoneAt: at, installationAt: at, actSignedAt: at} : {}),
    ...(input.price ? {priceOverridePerSqft: input.price} : {}),
    measurements: {rooms: [{id: `${input.id}-r`, name: 'Офис', windows: [{
      id: `${input.id}-w`, name: 'Окно', width: 1524, height: 3048, qty: input.qty, actualWidth: 1524, actualHeight: 3048, actualQty: input.qty,
      glassType: '', side: 'in', filmType: 'QA Solar 20', offeringId: PAY_OFFERING.id, measureScope: 'solar_film', catalogId: input.noFilm ? PAY_FILM_NO_STOCK.id : PAY_FILM_ID,
    }]}]},
    extraServices: [], extraExpenses: input.expenses || [], timeline: [{at, key: 'orderCreated', by: null}],
  };
}

export const payExpense = (id: string, label: string, amount: number, fault?: string) => ({id, type: 'other', label, amount, ...(fault ? {fault} : {})});
