import test from 'node:test';
import assert from 'node:assert/strict';
import { readHealth, findHealthXml, removeDuplicates } from '../src/apple.js';

const XML = `<?xml version="1.0"?><!DOCTYPE HealthData [<!ELEMENT Workout ((MetadataEntry|WorkoutRoute)*)>]><HealthData>
<Record type="HKQuantityTypeIdentifierHeartRate" value="60"/>
<Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="180.5" durationUnit="min" sourceName="Kim&apos;s &quot;Watch&quot; > 1" startDate="2026-12-06 07:00:00 -0800" endDate="2026-12-06 10:05:00 -0800">
 <MetadataEntry key="HKElevationAscended" value="12345 cm"/>
 <WorkoutStatistics type="HKQuantityTypeIdentifierActiveEnergyBurned" sum="2000" unit="kcal"/>
 <WorkoutStatistics type="HKQuantityTypeIdentifierDistanceWalkingRunning" sum="26.2" unit="mi"/>
 <WorkoutStatistics type="HKQuantityTypeIdentifierHeartRate" average="152.4" minimum="90" maximum="177" unit="count/min"/>
 <WorkoutRoute sourceName="W"><FileReference path="/workout-routes/route_2026-12-06_10.05am.gpx"/></WorkoutRoute>
</Workout>
<Workout workoutActivityType="HKWorkoutActivityTypeTraditionalStrengthTraining" duration="45" durationUnit="min" startDate="2026-12-08 18:00:00 -0800" endDate="2026-12-08 18:45:00 -0800"/>
<Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="184" durationUnit="min" totalDistance="42.3" totalDistanceUnit="km" sourceName="Strava" startDate="2026-12-06 07:00:03 -0800" endDate="2026-12-06 10:04:00 -0800"></Workout>
</HealthData>`;
const source = size => { const b = new TextEncoder().encode(XML), f = async () => b; f.stream = async () => new ReadableStream({ start(c) { for (let i = 0; i < b.length; i += size) c.enqueue(b.slice(i, i + size)); c.close(); } }); return new Map([['apple_health_export/export_cda.xml', f], ['apple_health_export/Exportación.xml', f]]); };

test('Apple Health: workouts, units, routes and duplicates, however the file is cut up', async () => {
  for (const size of [1, 7, 64, 1e6]) {
    const files = source(size), acts = await readHealth(files, findHealthXml(files));
    assert.equal(acts.length, 2); const [run, gym] = acts;
    assert.equal(run.date.toISOString(), '2026-12-06T15:00:00.000Z'); assert.equal(run.elapsed, 11100); assert.equal(run.moving, 10830);
    assert.ok(Math.abs(run.dist - 42164.8) < 1); assert.ok(Math.abs(run.gain - 123.45) < .01);
    assert.deepEqual(run.file, ['apple_health_export/workout-routes/route_2026-12-06_10.05am.gpx']);
    assert.deepEqual([run.hr, run.hrMax, gym.hr], [152.4, 177, 0]);
    assert.equal(gym.name, 'Traditional Strength Training'); assert.equal(gym.elapsed, 2700);
  }
});
test('back-to-back workouts from one watch are not duplicates', () => {
  const a = (m, source) => ({ date: new Date(2026, 0, 1, 7, m), elapsed: 1800, dist: 5000, gain: 0, file: [], source });
  assert.equal(removeDuplicates([a(0, 'Watch'), a(30, 'Watch')]).length, 2);
  assert.equal(removeDuplicates([a(0, 'Watch'), a(1, 'Strava')]).length, 1);
});
