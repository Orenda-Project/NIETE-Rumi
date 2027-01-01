import { describe, expect, it } from 'vitest';
import { homeFor, redirectFor } from '../lib/homeRoute';

const admin = { role: 'admin' };

describe('the Admin role sees User management and nothing else', () => {
  it('lands there', () => {
    expect(homeFor(admin)).toBe('/portal/admin/users');
  });
  it.each(['/portal/dashboard', '/portal/coach', '/portal/leader', '/portal/account', '/portal/analytics/schools', '/portal', '/portal/administrator'])('%s sends an admin back', (p) => {
    expect(redirectFor(admin, p)).toBe('/portal/admin/users');
  });
  it.each(['/portal/admin/users', '/portal/admin/users/new', '/portal/admin/schools/x', '/portal/login', '/portal/privacy'])('%s is open to an admin', (p) => {
    expect(redirectFor(admin, p)).toBeNull();
  });
});

describe('nobody else opens it, and nobody else moves', () => {
  it.each([
    [{ role: 'teacher' }, '/portal/dashboard'], [{ role: null }, '/portal/dashboard'], [{ role: 'coach' }, '/portal/leader'],
    [{ role: 'principal' }, '/portal/leader'], [{ role: 'unregistered', analyticsOnly: true }, '/portal/analytics/schools'],
  ])('%o goes to their own home', (user, home) => {
    expect(redirectFor(user, '/portal/admin/users')).toBe(home);
    expect(homeFor(user)).toBe(home);
  });
  it('a coach keeps every coach address', () => {
    for (const p of ['/portal/coach', '/portal/coach/people', '/portal/leader', '/portal/dashboard']) expect(redirectFor({ role: 'coach' }, p)).toBeNull();
  });
});
