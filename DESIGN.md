---
name: FormBanao AI
description: Paper and pencil for form creation, quiet tables for daily work.
colors:
  primary: "#c33e0b"
  ink: "#24231f"
  muted: "#66635e"
  desk: "#fbfbfa"
  paper: "#ffffff"
  field: "#8a8179"
  peach: "#fff1df"
  apricot: "#ffe2c4"
  green: "#126a45"
typography:
  display:
    fontFamily: "DM Sans Variable, sans-serif"
    fontSize: "38px"
    fontWeight: 750
    lineHeight: 1.18
    letterSpacing: "-0.04em"
  heading:
    fontFamily: "DM Sans Variable, sans-serif"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: 1.25
  body:
    fontFamily: "DM Sans Variable, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  control: "10px"
  panel: "16px"
spacing:
  compact: "8px"
  group: "16px"
  section: "32px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.paper}"
    rounded: "{rounded.control}"
    height: "42px"
---
# FormBanao AI

## Overview

A warm paper-and-pencil workspace for coaching teams and event organisers. The dashboard invites people to describe a form. Once they start working, questions, payment references and registration status take priority.

## Colors

Use burnt orange for the primary action and current navigation item. Pair published and paid states with green and a word. Keep the user-selected form theme separate from the workspace palette. Field edges use a darker neutral than row dividers.

## Typography

Serve DM Sans locally. Use tabular numbers for counts and money. Leave room for Devanagari fallback and long mixed-language field labels. The form title wraps on small screens.

## Layout

Keep the active form visible in the desktop navigation. At 980px and below, a menu button opens the same navigation in a drawer. At 750px, stack the editor, preview and field controls. Keep wide spreadsheets scrollable inside their own region.

## Elevation & Depth

Reserve the warm shadow for the prompt. Use light borders and subtle shadows for work surfaces. Retain high-contrast keyboard outlines and native dialog focus.

## Shapes

Use rounded controls, 16px panels and the original paper illustration in public/paper.svg. Keep line icons consistent across actions.

## Components

The composer accepts English and Hinglish. Template buttons create a draft immediately. The list and grid share search and form actions. The respondent view shows progress, capacity and the local storage boundary. Use Motion for short view changes and disable movement when reduced motion is requested.

## Do's and Don'ts

- Keep the current form and the consequences of submitting visible.
- Distinguish local previews, simulated payments and confirmed sheet delivery.
- Keep decorative artwork out of the payment and response tables.
