# Screen map

Where each part of the interface is, and which code owns it. Parts that show the design but do no work yet say so when you press them. They are listed in [what is left to build](../todo.md).

Paths start at `apps/web/src`.

| Screen | Placement | Code |
|---|---|---|
| Public page, `#/` | What opens at the bare address. Always light. Menu, prompt box, showcase, sections, footer. The prompt goes to the video agent, every other button into the app. It may only promise what works | `pages/landing.tsx`, `root.tsx` |
| App frame | Icon rail on the left: Home, Avatar, Brand, Apps, Projects, then code, invite and preferences at the bottom. A second panel lists the pages of the open section and folds away. The helper and Sources, which opens AI sources, are at the top right. On phones the rail becomes a menu, and Home starts there with the ways to make something | `shell` |
| Home, `#/home` | Script box with avatar, voice and brand system, shortcuts, then cards for each kind of work. First steps show until there is an avatar, a voice source and a project. Phones get a shorter page | `pages/home` |
| Create | A menu beside the button: a new video in each shape, the ways to start, or a translation | `shell/create-menu.tsx` |
| Avatar | Script box for one avatar, then recent work. Avatars and Voices are in the panel | `pages/avatar`, `pages/avatars`, `pages/voices` |
| Brand | Brand systems, brand templates and the brand glossary | `pages/brand`, `pages/templates`, `pages/glossary` |
| Apps | Every way to make or change a video, by purpose. Translate, batch mode and the unfinished apps open from here | `pages/apps`, `pages/translate`, `pages/batch`, `modules` |
| Video agent, `#/agent` | Brief, avatar, voice, brand system, shape, style and length. Then a storyboard you can edit, reorder and open in the studio. With a script source the scenes are written, without one your own text is divided | `pages/agent.tsx`, `pages/agent` |
| Projects | Folders and projects, exported videos with a page to watch each one, and the trash | `pages/projects`, `pages/videos.tsx`, `pages/watch`, `pages/trash.tsx` |
| AI sources | One section per stage: choice, what is sent, cost, key, test | `pages/settings` |
| Studio, top | Left: back, project menu, name, shape, undo, redo, save state. Middle: brand system. Right: help, Generate and the helper | `editor/topbar.tsx` |
| Studio, left | Script of every scene with its avatar and voice. Add a scene or a recording below | `editor/script-panel.tsx` |
| Studio, centre | Canvas: click, drag, resize, double-click text. Zoom below it | `editor/stage.tsx` |
| Studio, right | Icon rail and one open panel: avatar, brand, AI tools, media, elements, music, captions, screen recorder, templates, layers, interactivity | `editor/panels` |
| Studio, bottom | Play, time, volume, scene pictures, add. It folds away | `editor/strip.tsx` |
| Generate | Scenes and their state, sources and what they receive, price, then export and the AI label | `editor/generate-modal.tsx` |

Below 1,024 pixels the studio shows one section at a time: Script, Canvas or Tools.

## Changing the design

| To change | Edit |
|---|---|
| Name | `packages/ui-theme/src/brand.ts`, and the title in `apps/web/index.html` |
| Colours, type, spacing, buttons | `packages/ui-theme` |
| Where things sit | `apps/web/src/shell` and `apps/web/src/editor` |
| Add or remove a page | One line in `features.ts` |
| Build an unfinished app | `modules/registry.ts` |
| Add or remove an editor tool | One line in `editor/tools.ts` |

## Same picture in the browser and the runner (plan, v1.2)

The canvas, the small pictures, the preview and the export share `drawFrame` in `packages/studio-core/src/compose.ts`, so they match. It relies on browser features. A plain ffmpeg version would differ in letter widths and line breaks. The plan has two steps:

1. Write a render plan document: frame size, timed layers, text that is already divided into lines, sounds with their volume, and the AI label.
2. Draw it in the runner, either with the same code in a browser without a window, or with ffmpeg checked against reference pictures from `drawFrame`.

The runner already makes videos from project files by opening the app in a browser without a window and calling `renderProject`. That works without step 1, but only in real time.

Visible text is in the code today. Moving it to one file per language is a plan.
