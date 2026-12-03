<div align="center">

<img src="assets/cover.svg" alt="Overseas Radar illustrative desktop and mobile interface" width="100%">

# Overseas Radar

**Discover overseas resources. Track important changes. Build your personal intelligence library.**

[简体中文](../README.md) · English

[Hibernation and recovery](HIBERNATION.md) · [Changelog](CHANGELOG.md)

</div>

## Overview

Overseas Radar is a personal web intelligence workspace built on Cloudflare Workers and D1. It brings together public financial resources, banking offers, mobile plans, eSIM information and public policy updates, with a private library and AI-assisted analysis.

The current release is **V1.0 RC1**, not a fully certified production release. Feature development and cloud operations are paused as of 2026-12-03. Public and preview URLs and Cron are disabled; automatic builds exclude all paths. The Worker, both D1 databases and secrets remain. See [project status](PROJECT_STATUS.md), [roadmap](ROADMAP.md), and [handover](HANDOVER.md) (Chinese). The cover is an illustration rather than a live screenshot.

## Features

- Public catalog, categories, tags, search and source links.
- Scheduled RSS and fixed-source monitoring, keyword subscriptions and Federal Register discovery.
- Manual verification, link checks, expiry dates, history and candidate review.
- Private bookmarks, folders, notes, tracking, comparison and Markdown export.
- Notifications, daily and weekly digests, optional Telegram and email adapters.
- AI-assisted Q&A, translation, summarization, categorization and duplicate suggestions using Workers AI.
- System health, manual task execution, data export and a responsive PWA with light and dark appearances.

## Get started

After restoring service, visit the [workspace](https://us-offer-radar-1128.abyssinian-pulsar.workers.dev). The public catalog requires no login; administrative workspaces require the configured ADMIN_TOKEN. On iPhone, open the website in Safari and choose Share → Add to Home Screen.

See the [Chinese README](../README.md) for the full page directory, local development commands, deployment configuration and project architecture.

## Status and limitations

The RC1 build passed 64 automated tests. Both databases passed integrity checks, and the homepage and system center loaded in a real cloud browser. The replacement Gemma 4 model passed a live inference test. The five scheduled jobs have since recorded 533 executions in total, with their latest results OK; 92 notifications and 41 extracted policy documents or abstracts were recorded at the freeze checkpoint. Authenticated end-to-end browser operations, iPhone installation, external search and delivery, long-term independent backups and comprehensive security testing still require validation.

External services are optional and require configuration. The private workspace is single-admin, not end-to-end encrypted. Do not store identity numbers, banking credentials, passwords or verification codes. All offers and policy interpretations must be verified against original official sources.

## Documentation

- [Hibernation and recovery (Chinese)](HIBERNATION.md): current controls, backup and recovery commands. SQL exports were generated; independent local saving and restoration have not been verified.

- [Version changelog](CHANGELOG.md)
- [Complete archived development history](development-history.md)

