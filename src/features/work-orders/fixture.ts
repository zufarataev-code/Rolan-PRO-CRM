/** Invented project for the tests: three services, three performers, three different times. No real people. */
export function workOrderFixture() {
  const window = (id: string, name: string, width: number, height: number, extra: Record<string, unknown> = {}) => ({
    id, name, width: width * 25.4, height: height * 25.4, qty: 1, measureScope: "smart_film", offeringId: "svc_smart", catalogId: "film_smart",
    smart: { connectionPointSide: "left" }, ...extra,
  });
  return {
    settings: {
      inputUnits: "inches",
      catalog: [{ id: "film_smart", brand: "Demo Smart", model: "95", category: "smart", price: 777, installerRate: 555 }],
      serviceOfferings: [{ id: "svc_smart", name: "Смарт-плёнка 95", direction: "smart", price: 777 }],
    },
    users: [
      { id: "u_owner", name: "Владелец", role: "owner", phone: "+15550000001", telegramChatId: "" },
      { id: "u_anna", name: "Анна Тестова", role: "installer", phone: "+15550000002", telegramChatId: "1001" },
      { id: "u_boris", name: "Борис Примеров", role: "installer", phone: "+15550000003", telegramChatId: "" },
    ],
    clients: [{ id: "c_1", name: "Клиент Образец", phone: "+15550000009", address: "1 Main St" }],
    orders: [{
      id: "order1", number: "R-000001-001", clientId: "c_1", address: "100 Example Avenue, Los Angeles, CA 90001", status: "installation_scheduled",
      total: 98765, installationAt: "2030-01-28T22:30:00.000Z", installerIds: ["u_anna", "u_boris"], notes: "Собака во дворе",
      siteInfo: { gateCode: "4321#", parkingAvailable: true, contactName: "Менеджер объекта", contactPhone: "+15550000010" },
      serviceSchedules: [
        { id: "offering:svc_smart", installationAt: "2030-01-29T16:00:00.000Z", endsAt: "2030-01-30T00:00:00.000Z", installerIds: ["u_anna", "u_boris"], hiredNames: [] },
        { id: "line:zone", installationAt: "2030-01-29T09:00:00", installerIds: ["u_anna"], hiredNames: [] },
        { id: "line:wires", installationAt: "2030-01-28T22:30:00.000Z", installerIds: [], hiredNames: ["Электрик Пробный"] },
      ],
      extraServices: [
        { id: "zone", label: "Подключение зоны", qty: 3, unit: "zone", offeringId: "svc_zone", offeringName: "Подключение зоны", price: 777, installerPay: 555 },
        { id: "wires", label: "Электромонтаж", qty: 1, unit: "fixed", price: 777 },
      ],
      measurements: { rooms: [
        { id: "r1", name: "Кабинет", windows: [window("w1", "Окно слева", 42, 78.5), window("w2", "", 48, 60, { qty: 2, smart: { connectionPointSide: "top" } })] },
        { id: "r2", name: "Спальня", windows: [window("w3", "Дверь", 0, 0)] },
      ] },
    }] as Record<string, unknown>[],
  };
}
