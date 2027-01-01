Feature: Schools analytics (the accounts that see only this page)
  # Web lane: `npm run e2e:web -- schools-analytics`. Covers the score averages of portal/src/portal/analytics/** and the
  # rule that leaves out an average from fewer than five teachers (dashboard/lib/small-groups.js, app_settings
  # portal_analytics_hide_small_groups). The run makes its own account (sign-in name web-analytics) and its own schools,
  # teachers ("… Testwala") and observations, in a month of 2025 that holds nothing else, so every average is known.

  Background:
    Given an account that signs in with a name and sees only Schools analytics
    And four schools of the run's own in one sector, with 1, 5, 6 and 7 teachers, each teacher observed once by a coach
    And two of those teachers observed once by the Digital Coach in the same month

  @AN01
  Scenario: With the rule on, an average from fewer than five teachers shows as —, and the page says why
    Given averages from fewer than five teachers are left out
    When the account signs in and opens that month
    Then the Overview shows the Avg HITL of all 19 teachers
    And it shows — for the Avg FICO of the two, and still says 2 scored
    And one line says "An average from fewer than 5 teachers shows as —"
    When the account opens Observations for that sector
    Then the school with one teacher shows — for Sections B, C and D, and still says 1 obs
    And the school with seven teachers shows its three scores, and so does the sector
    And the numbers sent to the browser hold no score for the school with one teacher
    When the account opens Information
    Then it explains when an average shows —

  @AN02
  Scenario: With the rule off, every average shows and the page does not mention the rule
    Given averages from fewer than five teachers are not left out
    When the account signs in and opens that month
    Then the Overview shows the Avg FICO of the two teachers
    When the account opens Observations for that sector
    Then the school with one teacher shows its three scores
    And neither page has a line about fewer than 5 teachers
