import assert from "node:assert/strict";
import test from "node:test";

import { canManageProject, parseResultsPage, projectOwnerLabel } from "../../src/lib/project-access";

const ownerId = "123e4567-e89b-42d3-a456-426614174001";
const otherId = "123e4567-e89b-42d3-a456-426614174002";

test("only the project owner or an administrator may manage a shared project", () => {
  const project = { owner_id: ownerId };
  assert.equal(canManageProject(project, { userId: ownerId, role: "operator" }), true);
  assert.equal(canManageProject(project, { userId: otherId, role: "operator" }), false);
  assert.equal(canManageProject(project, { userId: otherId, role: "admin" }), true);
});

test("project owners are labelled by name, falling back to a short id", () => {
  const names = new Map([[ownerId, "  Rani  "]]);
  assert.equal(projectOwnerLabel(ownerId, ownerId, names), "You");
  assert.equal(projectOwnerLabel(ownerId, otherId, names), "Rani");
  assert.equal(projectOwnerLabel(otherId, ownerId, names), "User 123e4567");
  assert.equal(projectOwnerLabel(ownerId, otherId, new Map([[ownerId, " "]])), "User 123e4567");
});

test("result pages accept only whole numbers in range", () => {
  assert.equal(parseResultsPage(undefined), 1);
  assert.equal(parseResultsPage("3"), 3);
  assert.equal(parseResultsPage(["2", "9"]), 2);
  for (const value of ["0", "-1", "1.5", "abc", "1001"]) assert.equal(parseResultsPage(value), 1);
});
