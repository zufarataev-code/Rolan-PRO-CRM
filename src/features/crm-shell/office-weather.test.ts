import assert from "node:assert/strict";
import test from "node:test";

import { readOfficeWeather } from "./office-weather";

test("a weather reading is degrees and a code, or nothing", () => {
  assert.deepEqual(readOfficeWeather({ current: { temperature_2m: 71.4, weather_code: 2 } }), { tempF: 71, code: 2 });
  assert.equal(readOfficeWeather(null), null);
  assert.equal(readOfficeWeather({ current: {} }), null);
});
