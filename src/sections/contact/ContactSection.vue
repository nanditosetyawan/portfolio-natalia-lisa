<script setup lang="ts">
import { computed } from 'vue'
import { useSiteStore } from '../../stores/site'
import { useSnapshotDomReapply } from '../../editor/propertyRuntime'
import { resolveGuestViewportUnits, useInjectedTouchDesktopMode } from '../../composables/useTouchDesktopMode'

const site = useSiteStore()
useSnapshotDomReapply()
const isTouchDesktopMode = useInjectedTouchDesktopMode()
const unit = (value: string | undefined) => resolveGuestViewportUnits(value, isTouchDesktopMode.value)
const contact = computed(() => site.current.content.contact)
const vConfig = computed(() => site.current.visual.contact)
const contactImageSrc = computed(() => site.mediaSourceForUsage(contact.value.personMediaUsageId))

// SVG decoration transform helper
const decorTransform = (dec: { translateX: number; translateY: number; rotation: number }) =>
  `translate(${dec.translateX}, ${dec.translateY}) rotate(${dec.rotation})`

const d = computed(() => vConfig.value.bgDecorations)

// Computed styles for TypeScript compatibility
const sectionStyle = computed(() => ({
  backgroundColor: vConfig.value.section.backgroundColor,
  minHeight: unit(vConfig.value.section.minHeight),
  overflow: vConfig.value.section.overflow,
  display: vConfig.value.section.display,
  flexDirection: vConfig.value.section.flexDirection,
  alignItems: vConfig.value.section.alignItems,
  justifyContent: vConfig.value.section.justifyContent
} as any))

const contentStyle = computed(() => ({
  flexDirection: vConfig.value.container.flexDirection,
  alignItems: vConfig.value.container.alignItems,
  justifyContent: vConfig.value.container.justifyContent
} as any))
</script>

<template>
  <section
    id="contact"
    data-editor-section-id="contact"
    data-entity-id="contact-section-bg"
    class="contact-section"
    :class="{ 'is-touch-desktop': isTouchDesktopMode }"
    aria-label="Contact section"
    :style="sectionStyle"
  >
    <!-- Background medical icon pattern -->
    <div class="contact-bg-pattern" aria-hidden="true" :style="{
      width: vConfig.bgPattern.width,
      height: vConfig.bgPattern.height
    }">
      <svg class="bg-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1400 700" preserveAspectRatio="xMidYMid slice" :style="{ color: vConfig.bgPattern.color }">
        <!-- Stethoscope left-center area -->
        <g :opacity="d.decorStethoscope.opacity" stroke="currentColor" :stroke-width="d.decorStethoscope.strokeWidth" fill="none">
          <circle cx="340" cy="480" r="28"/>
          <path d="M340 452 C340 420 310 400 310 370 C310 340 330 325 350 325 C370 325 390 340 390 370"/>
          <circle cx="390" cy="370" r="12"/>
        </g>
        <!-- Syringe top-left -->
        <g :opacity="d.decorSyringeTop.opacity" stroke="currentColor" :stroke-width="d.decorSyringeTop.strokeWidth" fill="none" :transform="decorTransform(d.decorSyringeTop)">
          <rect x="0" y="0" width="18" height="70" rx="3"/>
          <rect x="5" y="-20" width="8" height="25" rx="2"/>
          <line x1="9" y1="70" x2="9" y2="90"/>
          <line x1="0" y1="20" x2="-8" y2="20"/>
          <line x1="0" y1="35" x2="-8" y2="35"/>
          <line x1="0" y1="50" x2="-8" y2="50"/>
        </g>
        <!-- Hexagonal molecular structure center-left -->
        <g :opacity="d.decorMolecule.opacity" stroke="currentColor" :stroke-width="d.decorMolecule.strokeWidth" fill="none">
          <polygon points="200,420 230,403 260,420 260,454 230,471 200,454"/>
          <line x1="260" y1="420" x2="290" y2="403"/>
          <polygon points="290,386 320,369 350,386 350,420 320,437 290,420"/>
          <line x1="200" y1="454" x2="170" y2="471"/>
          <polygon points="140,471 170,454 200,471 200,505 170,522 140,505"/>
        </g>
        <!-- DNA/helix right area -->
        <g :opacity="d.decorDna.opacity" stroke="currentColor" :stroke-width="d.decorDna.strokeWidth" fill="none">
          <path d="M1050,60 C1080,80 1110,100 1080,120 C1050,140 1020,160 1050,180 C1080,200 1110,220 1080,240 C1050,260 1020,280 1050,300"/>
          <path d="M1090,60 C1060,80 1030,100 1060,120 C1090,140 1120,160 1090,180 C1060,200 1030,220 1060,240 C1090,260 1120,280 1090,300"/>
          <line x1="1050" y1="80" x2="1090" y2="80"/>
          <line x1="1055" y1="120" x2="1085" y2="120"/>
          <line x1="1050" y1="160" x2="1090" y2="160"/>
          <line x1="1055" y1="200" x2="1085" y2="200"/>
          <line x1="1050" y1="240" x2="1090" y2="240"/>
          <line x1="1055" y1="280" x2="1085" y2="280"/>
        </g>
        <!-- Hexagon top-right area -->
        <g :opacity="d.decorHexagon.opacity" stroke="currentColor" :stroke-width="d.decorHexagon.strokeWidth" fill="none">
          <polygon points="1200,80 1240,57 1280,80 1280,126 1240,149 1200,126"/>
        </g>
        <!-- Pill icon right-center -->
        <g :opacity="d.decorPill.opacity" stroke="currentColor" :stroke-width="d.decorPill.strokeWidth" fill="none" :transform="decorTransform(d.decorPill)">
          <rect x="0" y="0" width="22" height="52" rx="11"/>
          <line x1="0" y1="26" x2="22" y2="26"/>
        </g>
        <!-- Heart/EKG area bottom-left -->
        <g :opacity="d.decorEcg.opacity" stroke="currentColor" :stroke-width="d.decorEcg.strokeWidth" fill="none">
          <path d="M80,580 L120,580 L140,540 L160,620 L180,500 L200,580 L240,580"/>
        </g>
        <!-- Syringe bottom-right -->
        <g :opacity="d.decorSyringeBottom.opacity" stroke="currentColor" :stroke-width="d.decorSyringeBottom.strokeWidth" fill="none" :transform="decorTransform(d.decorSyringeBottom)">
          <rect x="0" y="0" width="16" height="60" rx="3"/>
          <rect x="4" y="-18" width="8" height="22" rx="2"/>
          <line x1="8" y1="60" x2="8" y2="78"/>
        </g>
        <!-- Cross icon top-left area -->
        <g :opacity="d.decorCross.opacity" stroke="currentColor" :stroke-width="d.decorCross.strokeWidth" fill="none">
          <line x1="500" y1="80" x2="500" y2="140"/>
          <line x1="470" y1="110" x2="530" y2="110"/>
        </g>
        <!-- Stethoscope right-bottom -->
        <g :opacity="d.decorStethoscopeBottom.opacity" stroke="currentColor" :stroke-width="d.decorStethoscopeBottom.strokeWidth" fill="none">
          <circle cx="1300" cy="580" r="22"/>
          <path d="M1300 558 C1300 530 1275 512 1275 488 C1275 464 1292 452 1308 452 C1324 452 1340 464 1340 488"/>
          <circle cx="1340" cy="488" r="10"/>
        </g>
      </svg>
    </div>

    <!-- Main content wrapper -->
    <div
      class="contact-content"
      :style="contentStyle"
    >
      <!-- Left: text block -->
      <div
        class="contact-text-block"
        :style="{
          flexBasis: vConfig.textBlock.flexBasis,
          padding: vConfig.textBlock.padding,
          gap: vConfig.textBlock.gap
        }"
      >
        <h2
          class="contact-title"
          :data-entity-id="contact.id"
          :style="{
            fontFamily: vConfig.title.fontFamily,
            fontSize: unit(vConfig.title.fontSize),
            fontWeight: vConfig.title.fontWeight,
            color: vConfig.title.color,
            textTransform: vConfig.title.textTransform,
            letterSpacing: vConfig.title.letterSpacing,
            whiteSpace: vConfig.title.whiteSpace,
            display: vConfig.title.display
          }"
        >
          <span class="contact-line1" :style="{ fontSize: unit(vConfig.line1.fontSize), letterSpacing: vConfig.line1.letterSpacing, whiteSpace: vConfig.line1.whiteSpace, display: vConfig.line1.display }">{{ contact.line1 }}</span>
          <span class="contact-line2" :style="{ fontSize: unit(vConfig.line2.fontSize), letterSpacing: vConfig.line2.letterSpacing, whiteSpace: vConfig.line2.whiteSpace, display: vConfig.line2.display }">{{ contact.line2 }}</span>
        </h2>
        <div
          class="contact-cta-slot"
          :style="{
            marginTop: vConfig.cta.marginTop,
            alignSelf: vConfig.cta.alignSelf
          }"
        >
          <a
            href="#"
            :data-entity-id="contact.cta.id"
            @click.prevent="$router.push({ name: 'contact-detail' })"
            class="contact-cta"
            id="contact-click-here"
            :style="{
              display: vConfig.cta.display,
              fontFamily: vConfig.cta.fontFamily,
              fontWeight: vConfig.cta.fontWeight,
              fontSize: unit(vConfig.cta.fontSize),
              letterSpacing: vConfig.cta.letterSpacing,
              textTransform: vConfig.cta.textTransform,
              color: vConfig.cta.color,
              cursor: vConfig.cta.cursor,
              transition: vConfig.cta.transition,
              '--underline-bg': vConfig.ctaUnderline.background,
              '--underline-bottom': vConfig.ctaUnderline.bottom,
              '--underline-height': vConfig.ctaUnderline.height
            }"
          >
            {{ contact.cta.text }}
          </a>
        </div>
      </div>

      <!-- Right: person image -->
      <div class="contact-person" aria-label="Person image">
        <img v-if="contactImageSrc" :src="contactImageSrc" alt="Person image" class="contact-person-image" width="740" height="1343" loading="lazy" decoding="async" :data-media-usage-id="contact.personMediaUsageId" :style="{
          width: unit(vConfig.personImage.width),
          height: vConfig.personImage.height,
          filter: vConfig.personImage.filter,
          zIndex: vConfig.personImage.zIndex,
          objectPosition: site.mediaObjectPositionForUsage(contact.personMediaUsageId)
        }"/>
      </div>
    </div>
  </section>
</template>

<style scoped>
.contact-section {
  position: relative;
  width: 100%;
  min-height: calc(120 * var(--guest-vh-unit, 1vh));
  background-color: #7B2329;
  overflow: hidden;
  isolation: isolate;
  display: flex;
  align-items: stretch;
}

/* ── Background Pattern ── */
.contact-bg-pattern {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 0;
}
.bg-svg {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

/* ── Main Content Layout ── */
.contact-content {
  position: relative;
  width: 100%;
  display: flex;
  flex-direction: row;
  align-items: flex-end;
  min-height: calc(120 * var(--guest-vh-unit, 1vh));
  padding: 0;
}

/* ── Text Block (Left ~60%) ── */
.contact-text-block {
  flex: 0 0 62%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: flex-start;
  padding: 3rem 3rem 6rem 4.5rem;
  gap: 1rem;
}

.contact-title {
  position: relative;
  z-index: 2;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  line-height: 0.88;
  font-family: 'Impact', 'Arial Black', 'Franklin Gothic Heavy', sans-serif;
  font-weight: 900;
  text-transform: uppercase;
}

.contact-line1 {
  font-size: clamp(5rem, calc(9 * var(--guest-vw-unit, 1vw)), 9.5rem);
  letter-spacing: -0.02em;
  white-space: nowrap;
  display: block;
}

.contact-line2 {
  font-size: clamp(3rem, calc(7 * var(--guest-vw-unit, 1vw)), 7.5rem);
  letter-spacing: -0.02em;
  white-space: nowrap;
  display: block;
}

.contact-cta-slot {
  position: relative;
  width: 100%;
  min-height: 1.8rem;
  flex-shrink: 0;
}

.contact-cta {
  display: inline-block;
  text-align: center;
  text-shadow: none;
  font-family: 'Impact', 'Arial Black', 'Franklin Gothic Heavy', sans-serif;
  font-weight: 900;
  font-size: clamp(0.9rem, calc(1.2 * var(--guest-vw-unit, 1vw)), 1.2rem);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #ffffff;
  text-decoration: none;
  cursor: pointer;
  white-space: nowrap;
  transition: opacity 0.2s ease, letter-spacing 0.2s ease;
  position: absolute;
  top: 0;
  left: 0;
  z-index: 2;
}
.contact-cta::after {
  content: '';
  position: absolute;
  bottom: var(--underline-bottom);
  left: 0;
  width: 100%;
  height: var(--underline-height);
  background: var(--underline-bg);
  transform: scaleX(1);
  transform-origin: left;
  transition: transform 0.25s ease;
}
.contact-cta:hover {
  opacity: 0.75;
  letter-spacing: 0.14em;
}
.contact-cta:hover::after {
  transform: scaleX(0);
}

/* ── Person Image Block (Right ~38%) ── */
.contact-person {
  flex: 0 0 38%;
  position: relative;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  align-self: stretch;
  overflow: visible;
  padding-bottom: 2rem;
}

.contact-person-image {
  width: clamp(180px, calc(22 * var(--guest-vw-unit, 1vw)), 320px);
  height: auto;
  filter: drop-shadow(0 0 40px rgba(255,255,255,0.08));
}

/* ── Responsive (Native Mobile ONLY, strictly off in touch-desktop & desktop) ── */
@media (max-width: 767px) {
  .contact-section:not(.is-touch-desktop) {
    min-height: auto !important;
    padding-top: clamp(3.5rem, 10vw, 5rem);
    padding-bottom: max(2rem, env(safe-area-inset-bottom));
  }
  .contact-section:not(.is-touch-desktop) .contact-content {
    flex-direction: column !important;
    align-items: stretch !important;
    min-height: auto !important;
    gap: 1.75rem;
  }
  .contact-section:not(.is-touch-desktop) .contact-text-block {
    flex: none !important;
    width: 100%;
    box-sizing: border-box;
    padding:
      0
      max(1.25rem, env(safe-area-inset-right))
      0
      max(1.25rem, env(safe-area-inset-left)) !important;
    gap: 0.85rem;
  }
  .contact-section:not(.is-touch-desktop) .contact-title {
    max-width: 100%;
    white-space: normal !important;
  }
  .contact-section:not(.is-touch-desktop) .contact-line1 {
    font-size: clamp(2.4rem, 13.5vw, 4.5rem) !important;
    white-space: normal !important;
    overflow-wrap: anywhere;
  }
  .contact-section:not(.is-touch-desktop) .contact-line2 {
    font-size: clamp(1.85rem, 11.2vw, 3.6rem) !important;
    white-space: normal !important;
    overflow-wrap: anywhere;
  }
  .contact-section:not(.is-touch-desktop) .contact-cta-slot {
    margin-top: 1.5rem !important;
    min-height: 44px;
  }
  .contact-section:not(.is-touch-desktop) .contact-cta {
    position: relative;
    display: inline-flex !important;
    align-items: center;
    min-height: 44px;
    font-size: clamp(0.95rem, 4.2vw, 1.15rem) !important;
  }
  .contact-section:not(.is-touch-desktop) .contact-person {
    flex: none;
    width: 100%;
    height: auto;
    align-self: auto;
    padding:
      0
      max(1.25rem, env(safe-area-inset-right))
      0
      max(1.25rem, env(safe-area-inset-left));
    box-sizing: border-box;
    justify-content: center;
    align-items: flex-end;
  }
  .contact-section:not(.is-touch-desktop) .contact-person-image {
    width: min(260px, 68vw) !important;
    max-width: 100%;
    max-height: 46svh;
    height: auto !important;
    object-fit: contain;
  }
}
</style>
