Feature: User management (the Admin role)
  # Web lane: `npm run e2e:web -- user-management`. Covers portal/src/portal/admin/**,
  # dashboard/routes/portal-user-admin.routes.js and the bot's user-admin services it saves through.
  # Rules: docs/features/user-management.md. The run makes its own admin account (sign-in name web-admin) and its own
  # people ("… Testwala"); it changes nobody the other features sign in as.

  Background:
    Given User management is switched on (app_settings portal_user_management)
    And there is an admin account that signs in with a name, reading in English

  @UM01
  Scenario: An admin signs in with an account name and gets User management, nothing else
    When the admin signs in on /portal/analytics/login
    Then the admin settles on /portal/admin/users and people are listed
    And the only two tabs are Users and Schools
    When the admin opens /portal/teacher
    Then the admin settles on /portal/admin/users again

  @UM02
  Scenario: With the switch off the admin is told so, and no list is served
    Given User management is switched off
    When the admin signs in on /portal/analytics/login
    Then the page says "User management is not switched on yet."
    And the server answers the list of users with 404

  @UM03 @data
  Scenario: The admin adds a teacher to a school, then removes that teacher from it
    When the admin adds a teacher with a new number, a name, a school and the level Primary
    Then the page says "User added"
    And the teacher is saved once, with that role, name and school
    When the admin removes the teacher from the school and confirms
    Then the page says "Removed from school"
    And the teacher's account is kept, with no school

  @UM04 @data
  Scenario: Adding a number that is already on record shows who holds it before anything is saved
    Given a teacher of the run's own at the first school
    When the admin adds that number as a principal of another school
    Then the page names the person, "is already on record", their role and school
    When the admin taps Cancel
    Then nothing about that person has changed, and the number still has exactly one account

  @UM05 @data
  Scenario: A school with people in it cannot be deactivated
    When the admin opens a school that has people, taps Deactivate school and confirms
    Then the page says who is still there and to move them first
    And the school is still active

  @UM06
  Scenario: A teacher or a coach cannot open User management or read its lists
    When a demo teacher, then a demo coach, signs in and opens /portal/admin/users
    Then each one settles on a page of their own, not on User management
    And the server answers the list of users with 403

  @UM07 @data
  Scenario: The admin adds a school, deactivates it and makes it active again
    When the admin adds a school with a new name and a sector
    Then the page says "School added" and the school is saved once, active
    When the admin taps Deactivate school and confirms
    Then the school is kept, marked inactive, and is not offered when adding a user
    When the admin taps Make active again
    Then the school is active

  @UM08
  Scenario: In Urdu the page turns right-to-left and an English school name keeps its own order
    When the admin switches the language to Urdu
    Then the page is right-to-left and titled "صارفین کا انتظام"
    And removing a person at a school asks with that school's name unbroken inside the Urdu sentence

  @UM09 @data
  Scenario: Changing a number to one another working teacher holds is refused, and neither account changes
    Given two teachers of the run's own at the first school
    When the admin edits the first one's number to the second one's and saves
    Then the page says the number is already used by another account
    And both teachers keep their own number, name, role and school

  @UM10 @data
  Scenario: A number that is not a full mobile number is named, and nobody is added
    When the admin adds a teacher with a number that is too short
    Then the page says "That is not a mobile number. It starts with 03 and has 11 digits."
    And no account is made
