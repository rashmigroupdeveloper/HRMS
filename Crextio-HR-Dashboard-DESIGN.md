---
version: "alpha"
name: "Crextio HR Dashboard"
description: "Crextio Welcome Testimonial Section is designed for showcasing social proof and customer credibility. Key features include reusable structure, responsive behavior, and production-ready presentation. It is suitable for component libraries and responsive product interfaces."
colors:
  primary: "#F5C518"
  secondary: "#9CA3AF"
  tertiary: "#EAB308"
  neutral: "#FFFFFF"
  background: "#FFFFFF"
  surface: "#1C1C1E"
  text-primary: "#8E8E93"
  text-secondary: "#1A1A1A"
  border: "#FFFFFF"
  accent: "#F5C518"
typography:
  display-lg:
    fontFamily: "Inter"
    fontSize: "48px"
    fontWeight: 500
    lineHeight: "48px"
    letterSpacing: "-0.025em"
  body-md:
    fontFamily: "Inter"
    fontSize: "10px"
    fontWeight: 400
    lineHeight: "15px"
  label-md:
    fontFamily: "Inter"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: "16px"
rounded:
  full: "9999px"
spacing:
  base: "4px"
  sm: "4px"
  md: "6px"
  lg: "8px"
  xl: "12px"
  gap: "4px"
  card-padding: "8px"
  section-padding: "32px"
components:
  button-primary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.neutral}"
    typography: "{typography.label-md}"
    rounded: "{rounded.full}"
    padding: "8px"
  button-link:
    textColor: "{colors.text-primary}"
    rounded: "{rounded.full}"
    padding: "8px"
  card:
    rounded: "24px"
    padding: "20px"
---

## Overview

- **Composition cues:**
  - Layout: Grid
  - Content Width: Full Bleed
  - Framing: Glassy
  - Grid: Strong

## Colors

The color system uses dark mode with #F5C518 as the main accent and #FFFFFF as the neutral foundation.

- **Primary (#F5C518):** Main accent and emphasis color.
- **Secondary (#9CA3AF):** Supporting accent for secondary emphasis.
- **Tertiary (#EAB308):** Reserved accent for supporting contrast moments.
- **Neutral (#FFFFFF):** Neutral foundation for backgrounds, surfaces, and supporting chrome.

- **Usage:** Background: #FFFFFF; Surface: #1C1C1E; Text Primary: #8E8E93; Text Secondary: #1A1A1A; Border: #FFFFFF; Accent: #F5C518

- **Gradients:** bg-gradient-to-br from-brand-bgStart to-brand-bgEnd, bg-gradient-to-t from-black/40 to-transparent via-transparent, bg-gradient-to-r from-red-500 to-purple-600

## Typography

Typography relies on Inter across display, body, and utility text.

- **Display (`display-lg`):** Inter, 48px, weight 500, line-height 48px, letter-spacing -0.025em.
- **Body (`body-md`):** Inter, 10px, weight 400, line-height 15px.
- **Labels (`label-md`):** Inter, 12px, weight 500, line-height 16px.

## Layout

Layout follows a grid composition with reusable spacing tokens. Preserve the grid, full bleed structural frame before changing ornament or component styling. Use 4px as the base rhythm and let larger gaps step up from that cadence instead of introducing unrelated spacing values.

Treat the page as a grid / full bleed composition, and keep that framing stable when adding or remixing sections.

- **Layout type:** Grid
- **Content width:** Full Bleed
- **Base unit:** 4px
- **Scale:** 4px, 6px, 8px, 12px, 16px, 20px, 24px, 32px
- **Section padding:** 32px
- **Card padding:** 8px, 9px, 10px, 16px
- **Gaps:** 4px, 8px, 12px, 16px

## Elevation & Depth

Depth is communicated through glass, border contrast, and reusable shadow or blur treatments. Keep those recipes consistent across hero panels, cards, and controls so the page reads as one material system.

Surfaces should read as glass first, with borders, shadows, and blur only reinforcing that material choice.

- **Surface style:** Glass
- **Borders:** 1px #000000; 1px #FFFFFF; 2px #000000; 1px #2C2C2E
- **Shadows:** rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0.05) 0px 1px 2px 0px; rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0.1) 0px 4px 6px -1px, rgba(0, 0, 0, 0.1) 0px 2px 4px -2px; rgba(180, 160, 100, 0.08) 0px 8px 32px 0px, rgba(255, 255, 255, 0.8) 0px 0px 0px 1px inset
- **Blur:** 20px, 4px, 12px

### Techniques
- **Gradient border shell:** Use a thin gradient border shell around the main card. Wrap the surface in an outer shell with 32px padding and a 38.400002px radius. Drive the shell with linear-gradient(to right bottom, rgb(245, 240, 232), rgb(255, 248, 214)) so the edge reads like premium depth instead of a flat stroke. Keep the actual stroke understated so the gradient shell remains the hero edge treatment. Inset the real content surface inside the wrapper with a slightly smaller radius so the gradient only appears as a hairline frame.

## Shapes

Shapes rely on a tight radius system anchored by 8px and scaled across cards, buttons, and supporting surfaces. Icon geometry should stay compatible with that soft-to-controlled silhouette.

Use the radius family intentionally: larger surfaces can open up, but controls and badges should stay within the same rounded DNA instead of inventing sharper or pill-only exceptions.

- **Corner radii:** 8px, 12px, 24px, 40px, 9999px
- **Icon treatment:** Linear
- **Icon sets:** Solar

## Components

Anchor interactions to the detected button styles. Reuse the existing card surface recipe for content blocks.

### Buttons
- **Primary:** background #1C1C1E, text #FFFFFF, radius 9999px, padding 8px, border 0px solid rgb(229, 231, 235).
- **Links:** text #8E8E93, radius 9999px, padding 8px, border 0px solid rgb(229, 231, 235).

### Cards and Surfaces
- **Card surface:** background rgba(255, 255, 255, 0.55), border 0px solid rgb(229, 231, 235), radius 24px, padding 20px, shadow rgba(180, 160, 100, 0.08) 0px 8px 32px 0px, rgba(255, 255, 255, 0.8) 0px 0px 0px 1px inset, blur 20px.

### Iconography
- **Treatment:** Linear.
- **Sets:** Solar.

## Do's and Don'ts

Use these constraints to keep future generations aligned with the current system instead of drifting into adjacent styles.

### Do
- Do use the primary palette as the main accent for emphasis and action states.
- Do keep spacing aligned to the detected 4px rhythm.
- Do reuse the Glass surface treatment consistently across cards and controls.
- Do keep corner radii within the detected 8px, 12px, 24px, 40px, 9999px family.

### Don't
- Don't introduce extra accent colors outside the core palette roles unless the page needs a new semantic state.
- Don't mix unrelated shadow or blur recipes that break the current depth system.
- Don't exceed the detected expressive motion intensity without a deliberate reason.

## Motion

Motion feels expressive but remains focused on interface, text, and layout transitions. Timing clusters around 150ms and 300ms. Easing favors ease and cubic-bezier(0.4. Hover behavior focuses on text and color changes. Scroll choreography uses GSAP ScrollTrigger for section reveals and pacing.

**Motion Level:** expressive

**Durations:** 150ms, 300ms, 700ms

**Easings:** ease, cubic-bezier(0.4, 0, 0.2, 1)

**Hover Patterns:** text, color, transform, shadow

**Scroll Patterns:** gsap-scrolltrigger
