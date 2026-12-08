"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { distanceKm, rankGpsCandidates } = require("./gps-dispatch");

test("distanceKm returns zero for identical points", () => {
  assert.equal(distanceKm({lat: 23.7, lng: 90.4}, {lat: 23.7, lng: 90.4}), 0);
});

test("rankGpsCandidates sorts nearest first", () => {
  const ranked = rankGpsCandidates({lat: 23.7, lng: 90.4}, [
    {id: "far", lat: 24.7, lng: 90.4},
    {id: "near", lat: 23.71, lng: 90.4}
  ]);
  assert.equal(ranked[0].id, "near");
  assert.ok(ranked[0].distanceKm < ranked[1].distanceKm);
});

test("rankGpsCandidates enforces the 200 km hard cap", () => {
  const ranked = rankGpsCandidates({lat: 23.7, lng: 90.4}, [
    {id: "inside", lat: 24.0, lng: 90.4},
    {id: "outside", lat: 26.0, lng: 90.4}
  ], 200);
  assert.deepEqual(ranked.map(x => x.id), ["inside"]);
});

test("invalid GPS coordinates are excluded", () => {
  assert.deepEqual(rankGpsCandidates({lat: 91, lng: 90}, [
    {id: "bad", lat: 23, lng: 90}
  ]), []);
  assert.deepEqual(rankGpsCandidates({lat: 23, lng: 90}, [
    {id: "bad", lat: 91, lng: 90},
    {id: "missing", lng: 90}
  ]), []);
});

test("invalid maximum distance is rejected", () => {
  assert.throws(() => rankGpsCandidates({lat: 23, lng: 90}, [], 0), TypeError);
});
