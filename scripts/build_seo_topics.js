#!/usr/bin/env node
/**
 * Programmatic Static Topic Monograph Generator for Chronicles of the Land (山河志)
 *
 * Modular architecture under `scripts/topics/` + `data/topics/` + `topics/assets/`.
 * Generates all static HTML pages (`topics/*.html`, including dynasty, story, journey,
 * featured, person/relic monographs, `index.html`, and `persons.html`) and synchronizes
 * `sitemap.xml` and `index.html`.
 *
 * Usage:
 *   node scripts/build_seo_topics.js              # Build topic HTMLs & sync tracked sitemap.xml / index.html
 *   node scripts/build_seo_topics.js --html-only  # Build gitignored topics/*.html only (used on deploy)
 *   node scripts/build_seo_topics.js --check      # Verify generator output & tracked sync files (CI)
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { TOPICS_DIR, computeTopicAssetHashes, isStandalonePersonMonograph } = require('./topics/config');
const { injectInlineAdSlot } = require('./topics/layout');
const { loadAtlasRuntime, loadSourcesBundle, loadTopicsData, fmtPersonSpanZh } = require('./topics/runtime');
const { buildDynastyPage } = require('./topics/pages/dynasty');
const { buildStorylinePage } = require('./topics/pages/story');
const { buildJourneyPage } = require('./topics/pages/journey');
const { buildFeaturedTopicPage } = require('./topics/pages/featured');
const { buildPersonPage } = require('./topics/pages/person');
const { buildPersonsIndexPage } = require('./topics/pages/persons_index');
const { buildPlacePage } = require('./topics/pages/place');
const { buildPlacesIndexPage } = require('./topics/pages/places_index');
const { buildTopicsIndexPage } = require('./topics/pages/index_page');
const { buildAboutPage } = require('./topics/pages/about');
const { buildPrivacyPage } = require('./topics/pages/privacy');
const { buildEmbedGalleryPage } = require('./topics/pages/embed_gallery');
const { computeSitemapXml, computeIndexHtml } = require('./topics/sync_site');

function buildPeerCooccurrenceMap(stdPersons, dynasties, loreData, eventsByKey, ctrl) {
  const stdByKey = new Map(stdPersons.map((p) => [p.key, p]));
  const pairTokens = new Map();

  const addEncounter = (kA, kB, year, coord) => {
    if (!kA || !kB || kA === kB || !stdByKey.has(kA) || !stdByKey.has(kB)) return;
    const pA = stdByKey.get(kA);
    const pB = stdByKey.get(kB);
    if (!pA.span || !pB.span || pA.span[0] > pB.span[1] || pB.span[0] > pA.span[1]) return;
    const pairKey = kA < kB ? `${kA}|${kB}` : `${kB}|${kA}`;
    let set = pairTokens.get(pairKey);
    if (!set) {
      set = new Set();
      pairTokens.set(pairKey, set);
    }
    const lonQ = coord ? Math.round(coord[0] * 4) : 0;
    const latQ = coord ? Math.round(coord[1] * 4) : 0;
    set.add(`${year}:${lonQ},${latQ}`);
  };

  for (const d of dynasties) {
    for (const m of d.milestones || []) {
      const pList = Array.isArray(m.persons) ? m.persons.filter((k) => stdByKey.has(k)) : [];
      for (let i = 0; i < pList.length; i++) {
        for (let j = i + 1; j < pList.length; j++) {
          addEncounter(pList[i], pList[j], m.year, m.coord);
        }
      }
    }
  }

  for (const lm of loreData.PLACE_LANDMARK_EVENTS || []) {
    const pList = Array.isArray(lm.persons) ? lm.persons.filter((k) => stdByKey.has(k)) : [];
    for (let i = 0; i < pList.length; i++) {
      for (let j = i + 1; j < pList.length; j++) {
        addEncounter(pList[i], pList[j], lm.year, lm.coord);
      }
    }
  }

  for (let i = 0; i < stdPersons.length; i++) {
    const a = stdPersons[i];
    const evsA = eventsByKey.get(a.key) || [];
    for (let j = i + 1; j < stdPersons.length; j++) {
      const b = stdPersons[j];
      if (!a.span || !b.span || a.span[0] > b.span[1] || b.span[0] > a.span[1]) continue;
      const evsB = eventsByKey.get(b.key) || [];
      for (const evA of evsA) {
        if (!evA.coord) continue;
        for (const evB of evsB) {
          if (evA.year !== evB.year || !evB.coord) continue;
          if (ctrl.projector.greatCircleKm(evA.coord, evB.coord) <= 35) {
            const avgCoord = [(evA.coord[0] + evB.coord[0]) / 2, (evA.coord[1] + evB.coord[1]) / 2];
            addEncounter(a.key, b.key, evA.year, avgCoord);
          }
        }
      }
    }
  }

  const peersByKey = new Map(stdPersons.map((p) => [p.key, []]));
  for (const [pairKey, tokens] of pairTokens.entries()) {
    const [kA, kB] = pairKey.split('|');
    const sharedCount = tokens.size;
    if (sharedCount < 1) continue;
    const pA = stdByKey.get(kA);
    const pB = stdByKey.get(kB);
    peersByKey.get(kA).push({ ...pB, sharedCount });
    peersByKey.get(kB).push({ ...pA, sharedCount });
  }

  for (const [k, list] of peersByKey.entries()) {
    list.sort(
      (a, b) =>
        b.sharedCount - a.sharedCount ||
        (b.evCount || 0) - (a.evCount || 0) ||
        a.key.localeCompare(b.key)
    );
    peersByKey.set(k, list.slice(0, 8));
  }
  return peersByKey;
}

function generateAllOutputs() {
  const { ctrl, dynasties, snapshots, loreData, enLocale, provinces } = loadAtlasRuntime();
  const sourcesBundle = loadSourcesBundle();
  const { dynastyNotes, featuredTopics, geoOverrides, placesCatalog } = loadTopicsData();
  const assetHashes = computeTopicAssetHashes();

  const allProfiles = loreData.PERSON_PROFILES || [];
  const stories = allProfiles.filter((p) => p && p.isStory);
  const journeys = loreData.HISTORICAL_JOURNEYS || [];
  const dynTitleByKey = new Map(dynasties.map((d) => [d.key, `${d.title}疆域政区图志`]));

  const standalonePersons = allProfiles
    .filter(isStandalonePersonMonograph)
    .sort((a, b) => {
      const aY = Array.isArray(a.span) ? a.span[0] : 0;
      const bY = Array.isArray(b.span) ? b.span[0] : 0;
      return aY - bY || a.key.localeCompare(b.key);
    });

  const allNonStoryPersons = allProfiles.filter((p) => p && !p.isStory);
  const eventsByKey = new Map();
  for (const p of allNonStoryPersons) {
    eventsByKey.set(p.key, ctrl._collectPersonEvents(p));
  }

  const stdPersonsForPeers = allNonStoryPersons.filter((p) => !p.isRelic);
  const peersByKey = buildPeerCooccurrenceMap(
    stdPersonsForPeers,
    dynasties,
    loreData,
    eventsByKey,
    ctrl
  );

  const linksByDynasty = new Map(dynasties.map((d) => [d.key, []]));
  const addDynRel = (dynKey, lnk) => {
    const arr = linksByDynasty.get(dynKey);
    if (arr && !arr.some((x) => x.href === lnk.href)) arr.push(lnk);
  };

  const personLinksByDynasty = new Map(dynasties.map((d) => [d.key, []]));
  const addDynPersonLink = (dynKey, lnk) => {
    const arr = personLinksByDynasty.get(dynKey);
    if (arr && !arr.some((x) => x.href === lnk.href)) arr.push(lnk);
  };

  for (const s of stories) {
    const matchedKeys = new Set();
    if (s.dynastyKey) matchedKeys.add(s.dynastyKey);
    for (const st of s.stops || []) {
      if (st.dynastyKey) matchedKeys.add(st.dynastyKey);
    }
    for (const dk of matchedKeys) {
      addDynRel(dk, { href: `story-${s.key}.html`, label: `沙盘：${s.zh}` });
    }
  }

  for (const j of journeys) {
    const years = (j.stops || []).map((s) => s.year).filter((y) => typeof y === 'number');
    for (const d of dynasties) {
      if (years.some((y) => y >= d.fromYear && y <= d.toYear)) {
        addDynPersonLink(d.key, {
          href: `journey-${j.key}.html`,
          label: `行迹：${j.titleZh}`,
        });
      }
    }
  }

  for (const p of standalonePersons) {
    if (p.dynastyKey) {
      const lbl = p.isRelic ? `国器：${p.zh}` : `${p.zh}（${fmtPersonSpanZh(p)}）`;
      addDynPersonLink(p.dynastyKey, {
        href: `person-${p.key}.html`,
        label: lbl,
      });
    }
  }

  /* ---------------- 内链兜底信号图（2026-12-18，阶段 2-2） ----------------
   *
   * 现状：351 个专题页里 315 个的「关联图志」不足 3 条
   * （0 条 63 页、1 条 160 页、2 条 92 页）。内链稀疏直接限制抓取深度与
   * 站内停留，是「访问量偏少」的可控原因之一。
   *
   * 原则：兜底链接**只能由已有数据推导**，不编造关系。四级信号按相关性降序：
   *   L1 同朝代人物页 / 同区域地点页（兄弟页，双向相关）
   *   L2 该页所属朝代页（主题归属）
   *   L3 时间上前后相邻的朝代页（朝代页专用，阅读序列）
   * 索引与工具页（index/persons/places/about/privacy/embed）不参与 ——
   * 它们本身的站内链接已远超 3 条，加关联区只会变成冗余导航。
   */

  // 同朝代人物页：供 person 页互链，也是 dynasty 页人物区的数据源
  const personsByDynasty = new Map();
  for (const p of standalonePersons) {
    if (!p.dynastyKey) continue;
    if (!personsByDynasty.has(p.dynastyKey)) personsByDynasty.set(p.dynastyKey, []);
    personsByDynasty.get(p.dynastyKey).push(p);
  }

  // 同区域地点页：places.json 的 regionGroup（如「关中与西北」）天然分组
  const placesByRegion = new Map();
  for (const pl of placesCatalog || []) {
    const rg = pl.regionGroup;
    if (!rg) continue;
    if (!placesByRegion.has(rg)) placesByRegion.set(rg, []);
    placesByRegion.get(rg).push(pl);
  }

  // 年份 → 朝代 key：地点页没有 dynastyKey，但 focusYear 落在哪个朝代区间是确定的
  const dynastyKeyByYear = (y) => {
    if (typeof y !== 'number') return null;
    const hit = dynasties.find((d) => y >= d.fromYear && y <= d.toYear);
    return hit ? hit.key : null;
  };

  const MIN_RELATED = 3;

  // 人物 key → profile（actors 里只有 personKey，要回查才能判断有无独立页）
  const allProfileByKey = new Map(allProfiles.map((p) => [p.key, p]));

  // 同朝代沙盘：story 页与 dynasty 页共用
  const storiesByDynasty = new Map();
  for (const s of stories) {
    const keys = new Set(
      [s.dynastyKey, ...(s.stops || []).map((st) => st.dynastyKey)].filter(Boolean)
    );
    for (const k of keys) {
      if (!storiesByDynasty.has(k)) storiesByDynasty.set(k, []);
      storiesByDynasty.get(k).push(s);
    }
  }

  // 只有独立成页的人物才能作为内链目标；其余人物只有地图深链
  const standaloneKeys = new Set(standalonePersons.map((p) => p.key));
  const personRelLink = (p) =>
    p && standaloneKeys.has(p.key)
      ? {
          href: `person-${p.key}.html`,
          label: p.isRelic ? `国器：${p.zh}` : p.zh,
        }
      : null;

  /* 按阶梯补足到 MIN_RELATED 条。add 负责去重，已有条目不重复计入。 */
  const fillRelated = (list, add, ladders) => {
    for (const ladder of ladders) {
      if (list.length >= MIN_RELATED) break;
      for (const lnk of ladder) {
        if (list.length >= MIN_RELATED) break;
        if (lnk && lnk.href) add(lnk.href, lnk.label);
      }
    }
  };

  for (const t of featuredTopics) {
    for (const dk of t.dynastyKeys || []) {
      addDynRel(dk, { href: `${t.slug}.html`, label: `专题：${t.shortZh.split('（')[0]}` });
    }
  }

  const dynPages = dynasties.map((d, idx) => {
    const relatedLinks = [];
    const seen = new Set();
    const add = (href, label) => {
      if (href && !seen.has(href)) {
        seen.add(href);
        relatedLinks.push({ href, label });
      }
    };
    for (const l of linksByDynasty.get(d.key) || []) add(l.href, l.label);
    const at = (i) => dynasties[i];
    fillRelated(relatedLinks, add, [
      /* L1 前后朝代：朝代页是序列化阅读，前一朝/后一朝是最自然的下一步 */
      [at(idx - 1), at(idx + 1)].map(
        (x) => x && { href: `${x.key}.html`, label: dynTitleByKey.get(x.key) }
      ),
      /* L2 隔一朝：无故事无专题的朝代（夏/商/西周/隋/五代/西晋）只靠 L1 只有 2 条 */
      [at(idx - 2), at(idx + 2)].map(
        (x) => x && { href: `${x.key}.html`, label: dynTitleByKey.get(x.key) }
      ),
      /* L3 该朝代表人物：人物区已单列，只在前两级不够时兜底 */
      (personsByDynasty.get(d.key) || []).map(personRelLink),
    ]);

    return buildDynastyPage({
      d,
      idx,
      allDynasties: dynasties,
      snapshots,
      enLocale,
      ctrl,
      provinces,
      sourcesBundle,
      dynastyNotes,
      relatedLinks,
      personLinks: personLinksByDynasty.get(d.key) || [],
      assetHashes,
    });
  });

  const storyPages = stories.map((s, idx) => {
    const relDynKeys = Array.from(
      new Set([s.dynastyKey, ...(s.stops || []).map((st) => st.dynastyKey)].filter(Boolean))
    );
    const relatedLinks = [];
    const seen = new Set();
    const add = (href, label) => {
      if (href && !seen.has(href)) {
        seen.add(href);
        relatedLinks.push({ href, label });
      }
    };
    for (const k of relDynKeys.filter((x) => dynTitleByKey.has(x))) {
      add(`${k}.html`, dynTitleByKey.get(k));
    }
    for (const ft of featuredTopics) {
      if ((ft.relatedSlugs || []).includes(`story-${s.key}`)) {
        add(`${ft.slug}.html`, `专题：${ft.shortZh.split('（')[0]}`);
      }
    }

    /* 沙盘页自带演员表，演员里凡有独立页的就是最相关的内链目标 */
    const actorLinks = [];
    for (const st of s.stops || []) {
      for (const ac of st.actors || []) {
        const p = ac.personKey ? allProfileByKey.get(ac.personKey) : null;
        const lnk = personRelLink(p);
        if (lnk) actorLinks.push(lnk);
      }
    }
    const siblingStories = [];
    for (const k of relDynKeys) {
      for (const o of storiesByDynasty.get(k) || []) {
        if (o.key !== s.key) {
          siblingStories.push({ href: `story-${o.key}.html`, label: `沙盘：${o.zh}` });
        }
      }
    }
    /* L3 相关朝代的前后朝代：该朝代只有这一场沙盘时（安史/赤壁/长征等名局
     * 常独占一朝），前两级都给不满 3 条，用时间相邻的朝代收口 */
    const storyNeighDyn = [];
    for (const k of relDynKeys) {
      const di = dynasties.findIndex((d) => d.key === k);
      if (di < 0) continue;
      for (const x of [dynasties[di - 1], dynasties[di + 1]]) {
        if (x) storyNeighDyn.push({ href: `${x.key}.html`, label: dynTitleByKey.get(x.key) });
      }
    }
    fillRelated(relatedLinks, add, [actorLinks, siblingStories, storyNeighDyn]);

    return buildStorylinePage({
      s,
      idx,
      allStories: stories,
      allDynasties: dynasties,
      sourcesBundle,
      relatedLinks,
      assetHashes,
    });
  });

  const profileByKey = new Map(allProfiles.map((p) => [p.key, p]));
  const journeyPages = journeys.map((j, idx) => {
    const years = (j.stops || []).map((s) => s.year).filter((y) => typeof y === 'number');
    const relatedLinks = [];
    const seen = new Set();
    const add = (href, label) => {
      if (href && !seen.has(href)) {
        seen.add(href);
        relatedLinks.push({ href, label });
      }
    };
    for (const d of dynasties) {
      if (years.some((y) => y >= d.fromYear && y <= d.toYear)) {
        add(`${d.key}.html`, dynTitleByKey.get(d.key));
      }
    }
    for (const ft of featuredTopics) {
      if ((ft.relatedSlugs || []).includes(`journey-${j.key}`)) {
        add(`${ft.slug}.html`, `专题：${ft.shortZh.split('（')[0]}`);
      }
    }

    /* 行迹页就是某个人的行程，主人公的人物页是最强相关内链 */
    const owner = personRelLink(profileByKey.get(j.key));
    const yMin = years.length ? Math.min(...years) : null;
    const yMax = years.length ? Math.max(...years) : null;
    const beforeDyn =
      yMin === null ? null : [...dynasties].reverse().find((d) => d.toYear < yMin);
    const afterDyn = yMax === null ? null : dynasties.find((d) => d.fromYear > yMax);
    fillRelated(relatedLinks, add, [
      owner ? [owner] : [],
      [beforeDyn, afterDyn].map(
        (x) => x && { href: `${x.key}.html`, label: dynTitleByKey.get(x.key) }
      ),
    ]);

    return buildJourneyPage({
      j,
      profile: profileByKey.get(j.key) || null,
      idx,
      allJourneys: journeys,
      allDynasties: dynasties,
      sourcesBundle,
      relatedLinks,
      assetHashes,
    });
  });

  const featuredPages = featuredTopics.map((topic) => {
    const relatedLinks = [];
    const seen = new Set();
    const add = (href, label) => {
      if (href && !seen.has(href)) {
        seen.add(href);
        relatedLinks.push({ href, label });
      }
    };
    for (const dk of topic.dynastyKeys || []) {
      if (dynTitleByKey.has(dk)) add(`${dk}.html`, dynTitleByKey.get(dk));
    }
    for (const rs of topic.relatedSlugs || []) {
      const sHit = stories.find((x) => `story-${x.key}` === rs);
      if (sHit) add(`${rs}.html`, `沙盘：${sHit.zh}`);
      const jHit = journeys.find((x) => `journey-${x.key}` === rs);
      if (jHit) add(`${rs}.html`, `行迹：${jHit.titleZh}`);
    }

    /* 同朝代的其他专题：同一时期的横向对照，是专题页最自然的延伸 */
    const siblingTopics = [];
    for (const o of featuredTopics) {
      if (o.slug === topic.slug) continue;
      const share = (o.dynastyKeys || []).some((k) => (topic.dynastyKeys || []).includes(k));
      if (share) siblingTopics.push({ href: `${o.slug}.html`, label: `专题：${o.shortZh.split('（')[0]}` });
    }
    const anchorIdx = dynasties.findIndex((d) => (topic.dynastyKeys || []).includes(d.key));
    const neighDyn =
      anchorIdx < 0
        ? []
        : [dynasties[anchorIdx - 1], dynasties[anchorIdx + 1]]
            .filter(Boolean)
            .map((x) => ({ href: `${x.key}.html`, label: dynTitleByKey.get(x.key) }));
    fillRelated(relatedLinks, add, [siblingTopics, neighDyn]);

    return buildFeaturedTopicPage({
      topic,
      allDynasties: dynasties,
      ctrl,
      geoOverrides,
      relatedLinks,
      assetHashes,
    });
  });

  const standaloneForNav = standalonePersons;
  const personBuildItems = standaloneForNav.map((profile, idx) => {
    const evs = eventsByKey.get(profile.key) || [];
    const relLinks = [];
    const seenHref = new Set();
    const addLink = (href, label) => {
      if (href && !seenHref.has(href)) {
        seenHref.add(href);
        relLinks.push({ href, label });
      }
    };

    const dynKeys = [];
    if (profile.dynastyKey && dynTitleByKey.has(profile.dynastyKey)) {
      dynKeys.push(profile.dynastyKey);
    }
    for (const ev of evs) {
      const dk = ev.dynasty && ev.dynasty.key;
      if (dk && dynTitleByKey.has(dk) && !dynKeys.includes(dk)) dynKeys.push(dk);
    }
    for (const dk of dynKeys.slice(0, 3)) {
      addLink(`${dk}.html`, dynTitleByKey.get(dk));
    }

    for (const s of stories) {
      const mentions = (s.stops || []).some(
        (st) =>
          (st.descZh || '').includes(profile.zh) ||
          (st.titleZh || '').includes(profile.zh) ||
          (Array.isArray(st.actors) &&
            st.actors.some((ac) => ac.personKey === profile.key || (ac.zh || '').includes(profile.zh)))
      );
      if (mentions || (s.descZh || '').includes(profile.zh) || (s.zh || '').includes(profile.zh)) {
        addLink(`story-${s.key}.html`, `沙盘：${s.zh}`);
      }
    }

    for (const ft of featuredTopics) {
      if (
        (ft.titleZh || '').includes(profile.zh) ||
        (ft.summaryZh || '').includes(profile.zh)
      ) {
        addLink(`${ft.slug}.html`, `专题：${ft.shortZh.split('（')[0]}`);
      }
    }

    /* 兜底阶梯（2026-12-18）：
     * L1 该朝沙盘 —— 与人物同期的战事，相关性高且不与 #sec-peers 重复；
     * L2 同朝代其他人物页 —— 与 #sec-peers（按共现关系选）不同源，重叠有限；
     * L3 前后朝代 —— 保证任何人物页都收得住 3 条。 */
    const dynStories = [];
    for (const dk of dynKeys.slice(0, 3)) {
      for (const o of storiesByDynasty.get(dk) || []) {
        dynStories.push({ href: `story-${o.key}.html`, label: `沙盘：${o.zh}` });
      }
    }
    const sameDynPersons = [];
    if (profile.dynastyKey) {
      for (const o of personsByDynasty.get(profile.dynastyKey) || []) {
        if (o.key !== profile.key) {
          const lnk = personRelLink(o);
          if (lnk) sameDynPersons.push(lnk);
        }
      }
    }
    const anchorIdx = profile.dynastyKey
      ? dynasties.findIndex((d) => d.key === profile.dynastyKey)
      : -1;
    const neighDyn =
      anchorIdx < 0
        ? []
        : [dynasties[anchorIdx - 1], dynasties[anchorIdx + 1]]
            .filter(Boolean)
            .map((x) => ({ href: `${x.key}.html`, label: dynTitleByKey.get(x.key) }));
    fillRelated(relLinks, addLink, [dynStories, sameDynPersons, neighDyn]);

    const built = buildPersonPage({
      profile,
      idx,
      allStandalonePersons: standaloneForNav,
      events: evs,
      allDynasties: dynasties,
      ctrl,
      enLocale,
      loreData,
      sourcesBundle,
      peers: profile.isRelic ? [] : peersByKey.get(profile.key) || [],
      relatedLinks: relLinks,
      assetHashes,
    });
    return { profile, ...built, events: evs };
  });

  const personPages = personBuildItems.map(({ filename, html, meta }) => ({ filename, html, meta }));

  const directoryOnlyPersons = allNonStoryPersons
    .filter((p) => !p.journeyKey && !isStandalonePersonMonograph(p))
    .sort((a, b) => {
      const aY = Array.isArray(a.span) ? a.span[0] : 0;
      const bY = Array.isArray(b.span) ? b.span[0] : 0;
      return aY - bY || a.key.localeCompare(b.key);
    })
    .map((profile) => {
      const evs = eventsByKey.get(profile.key) || [];
      const uniqueSites = [];
      for (const ev of evs) {
        if (ev.siteZh && !uniqueSites.includes(ev.siteZh)) uniqueSites.push(ev.siteZh);
      }
      return {
        profile,
        eventCount: evs.length,
        sampleSitesZh: uniqueSites.slice(0, 5).join('、'),
      };
    });

  const personProfileByKey = new Map(allNonStoryPersons.map((p) => [p.key, p]));
  const personsIndexPage = buildPersonsIndexPage({
    journeys,
    personProfileByKey,
    personMonographItems: personBuildItems,
    directoryOnlyPersons,
    allDynasties: dynasties,
    assetHashes,
  });

  const cityLoreList = loreData.CITY_LORE || [];
  const cityLoreByModern = new Map(cityLoreList.map((c) => [c.modern, c]));
  const strategicPasses = loreData.STRATEGIC_PASSES || [];

  const placeBuildItems = placesCatalog.map((place, idx) => {
    const cityLore = cityLoreByModern.get(place.modern);
    if (!cityLore) {
      throw new Error(`Missing CITY_LORE entry for place "${place.modern}" (${place.slug})`);
    }

    const personHits = [];
    for (const p of allNonStoryPersons) {
      const evs = eventsByKey.get(p.key) || [];
      let hits = 0;
      for (const ev of evs) {
        if (ev.coord && ctrl.projector.greatCircleKm(cityLore.coord, ev.coord) <= 35) {
          hits++;
        }
      }
      if (hits > 0) {
        personHits.push({
          key: p.key,
          zh: p.zh,
          hits,
          evCount: p.evCount || 0,
          href: p.journeyKey
            ? `journey-${p.journeyKey}.html`
            : isStandalonePersonMonograph(p)
              ? `person-${p.key}.html`
              : `../?person=${encodeURIComponent(p.key)}`,
        });
      }
    }
    personHits.sort(
      (a, b) => b.hits - a.hits || b.evCount - a.evCount || a.key.localeCompare(b.key)
    );
    const linkedPersons = personHits.slice(0, 12);

    const placeRelLinks = [];
    const seenRelHref = new Set();
    const addPlaceRel = (href, label) => {
      if (href && !seenRelHref.has(href)) {
        seenRelHref.add(href);
        placeRelLinks.push({ href, label });
      }
    };
    const baseTitleZh = String(place.displayTitleZh || '').split('（')[0];

    const linkedPersonHrefs = new Set(linkedPersons.map((lp) => lp.href));
    for (const j of journeys) {
      const hitStop = (j.stops || []).some(
        (st) => st.coord && ctrl.projector.greatCircleKm(cityLore.coord, st.coord) <= 35
      );
      if (hitStop && !linkedPersonHrefs.has(`journey-${j.key}.html`)) {
        addPlaceRel(`journey-${j.key}.html`, `行迹：${j.shortZh}`);
      }
    }
    for (const s of stories) {
      const hitStop = (s.stops || []).some(
        (st) => st.coord && ctrl.projector.greatCircleKm(cityLore.coord, st.coord) <= 35
      );
      if (hitStop) {
        addPlaceRel(`story-${s.key}.html`, `沙盘：${s.zh}`);
      }
    }
    for (const ft of featuredTopics) {
      const txt = `${ft.titleZh || ''} ${ft.summaryZh || ''}`;
      if (
        (place.modern && txt.includes(place.modern)) ||
        (baseTitleZh.length >= 2 && txt.includes(baseTitleZh))
      ) {
        addPlaceRel(`${ft.slug}.html`, `专题：${ft.shortZh.split('（')[0]}`);
      }
    }

    /* 兜底（2026-12-18）：地点页没有 dynastyKey，但 focusYear 落在哪个朝代区间
     * 是确定的；再不行就用同 regionGroup 的邻近城市。两级都不涉及 journey，
     * 不会与 #sec-persons 的行程链接重复。 */
    const placeDynKey = dynastyKeyByYear(place.focusYear);
    const regionSiblings = [];
    for (const o of placesByRegion.get(place.regionGroup) || []) {
      if (o.slug !== place.slug) {
        regionSiblings.push({ href: `place-${o.slug}.html`, label: o.displayTitleZh });
      }
    }
    const placeDynIdx = placeDynKey ? dynasties.findIndex((d) => d.key === placeDynKey) : -1;
    const placeNeighDyn =
      placeDynIdx < 0
        ? []
        : [dynasties[placeDynIdx - 1], dynasties[placeDynIdx + 1]]
            .filter(Boolean)
            .map((x) => ({ href: `${x.key}.html`, label: dynTitleByKey.get(x.key) }));
    fillRelated(placeRelLinks, addPlaceRel, [
      placeDynKey
        ? [{ href: `${placeDynKey}.html`, label: dynTitleByKey.get(placeDynKey) }]
        : [],
      regionSiblings,
      /* 青藏高原等单城市分组（拉萨）凑不满时，用所属朝代的前后朝代收口 */
      placeNeighDyn,
    ]);

    const built = buildPlacePage({
      place,
      idx,
      allPlaces: placesCatalog,
      cityLore,
      allDynasties: dynasties,
      ctrl,
      snapshots,
      loreData,
      sourcesBundle,
      geoOverrides,
      linkedPersons,
      relatedLinks: placeRelLinks.slice(0, 6),
      assetHashes,
    });
    return { place, ...built };
  });

  const placePages = placeBuildItems.map(({ filename, html, meta }) => ({ filename, html, meta }));

  const placesIndexPage = buildPlacesIndexPage({
    placeMonographItems: placeBuildItems,
    cityLoreList,
    strategicPasses,
    allDynasties: dynasties,
    loreData,
    ctrl,
    assetHashes,
  });

  const dynMeta = dynPages.map((p) => p.meta);
  const storyMeta = storyPages.map((p) => p.meta);
  const journeyMeta = journeyPages.map((p) => p.meta);
  const featuredMeta = featuredPages.map((p) => p.meta);
  const personMeta = personPages.map((p) => p.meta);
  const placeMeta = placePages.map((p) => p.meta);

  const indexPage = buildTopicsIndexPage({
    dynMeta,
    storyMeta,
    journeyMeta,
    featuredMeta,
    personMeta,
    placeMeta,
    totalPersonDirectoryCount: allNonStoryPersons.length,
    totalCitiesCount: cityLoreList.length,
    totalPassesCount: strategicPasses.length,
    allDynasties: dynasties,
    assetHashes,
  });

  const aboutArgs = {
    dynasties,
    assetHashes,
  };
  const aboutZhPage = buildAboutPage({ ...aboutArgs, lang: 'zh' });
  const aboutEnPage = buildAboutPage({ ...aboutArgs, lang: 'en' });
  const privacyZhPage = buildPrivacyPage({ ...aboutArgs, lang: 'zh' });
  const privacyEnPage = buildPrivacyPage({ ...aboutArgs, lang: 'en' });
  const embedGalleryZhPage = buildEmbedGalleryPage({ dynasties, assetHashes, lang: 'zh' });
  const embedGalleryEnPage = buildEmbedGalleryPage({ dynasties, assetHashes, lang: 'en' });

  // 集中注入文内刊记：作用于每页最终 HTML（幂等、免疫条件分支与双语结构）。
  const allTopicPages = [
    ...dynPages,
    ...storyPages,
    ...journeyPages,
    ...featuredPages,
    ...personPages,
    ...placePages,
    personsIndexPage,
    placesIndexPage,
    indexPage,
    aboutZhPage,
    aboutEnPage,
    privacyZhPage,
    privacyEnPage,
    embedGalleryZhPage,
    embedGalleryEnPage,
  ].map((p) => (p && p.html ? { ...p, html: injectInlineAdSlot(p.html) } : p));
  const sitemapRes = computeSitemapXml(
    dynMeta,
    storyMeta,
    journeyMeta,
    featuredMeta,
    personMeta,
    placeMeta
  );
  const indexHtmlRes = computeIndexHtml(
    dynMeta,
    storyMeta,
    journeyMeta,
    featuredMeta,
    dynasties,
    snapshots,
    loreData,
    enLocale,
    personMeta,
    placeMeta
  );

  return {
    allTopicPages,
    counts: {
      dyn: dynPages.length,
      story: storyPages.length,
      journey: journeyPages.length,
      featured: featuredPages.length,
      person: personPages.length,
      place: placePages.length,
      directoryOnly: directoryOnlyPersons.length,
      totalNonStoryPersons: allNonStoryPersons.length,
      sitemapUrls: sitemapRes.addedCount,
    },
    extraFiles: [sitemapRes, indexHtmlRes].filter(Boolean),
  };
}

function runCheck(outputs) {
  const drift = [];
  const expectedNames = new Set(outputs.allTopicPages.map((p) => p.filename));
  if (expectedNames.size === 0 || outputs.allTopicPages.some((p) => !p.html)) {
    drift.push('empty generated topic page output');
  }

  for (const f of outputs.extraFiles) {
    if (!fs.existsSync(f.path) || fs.readFileSync(f.path, 'utf8') !== f.content) {
      drift.push(`stale ${path.relative(path.resolve(__dirname, '..'), f.path)}`);
    }
  }

  if (drift.length) {
    console.error(`✗ Topic site metadata is out of sync (${drift.length} issue${drift.length > 1 ? 's' : ''}):`);
    for (const d of drift.slice(0, 20)) console.error(`  - ${d}`);
    if (drift.length > 20) console.error(`  ... and ${drift.length - 20} more`);
    console.error('Run `node scripts/build_seo_topics.js` to synchronize.');
    return 1;
  }

  const { counts } = outputs;
  const totalPages =
    counts.dyn + counts.story + counts.journey + counts.featured + counts.person + counts.place + 9;
  console.log(
    `✓ Verified ${totalPages} generated topic pages; tracked sitemap.xml and index.html are up to date`
  );
  return 0;
}

function runWrite(outputs, { htmlOnly = false } = {}) {
  fs.mkdirSync(TOPICS_DIR, { recursive: true });
  const expectedNames = new Set(outputs.allTopicPages.map((p) => p.filename));
  for (const name of fs.readdirSync(TOPICS_DIR)) {
    if (name.endsWith('.html') && !expectedNames.has(name)) {
      fs.unlinkSync(path.join(TOPICS_DIR, name));
    }
  }
  for (const page of outputs.allTopicPages) {
    const full = path.join(TOPICS_DIR, page.filename);
    if (!fs.existsSync(full) || fs.readFileSync(full, 'utf8') !== page.html) {
      fs.writeFileSync(full, page.html, 'utf8');
    }
  }
  if (!htmlOnly) {
    for (const f of outputs.extraFiles) {
      if (!fs.existsSync(f.path) || fs.readFileSync(f.path, 'utf8') !== f.content) {
        fs.writeFileSync(f.path, f.content, 'utf8');
      }
    }
  }
  const { counts } = outputs;
  const syncSuffix = htmlOnly
    ? '(HTML-only deploy build)'
    : `and index.html (${counts.sitemapUrls} static URLs added to sitemap.xml)`;
  console.log(
    `✓ Generated ${counts.dyn} dynasty pages, ${counts.story} storyline pages, ${counts.journey} journey pages, ${counts.featured} featured pages, ${counts.person} person/relic pages, ${counts.place} place pages, persons.html, places.html, about.html, about-en.html, privacy.html, privacy-en.html, embed.html, embed-en.html, ${syncSuffix}`
  );
  return 0;
}

if (require.main === module) {
  const isCheck = process.argv.includes('--check');
  const htmlOnly = process.argv.includes('--html-only');
  const outputs = generateAllOutputs();
  process.exitCode = isCheck ? runCheck(outputs) : runWrite(outputs, { htmlOnly });
}

module.exports = { generateAllOutputs };
