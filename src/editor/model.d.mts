export interface MediaImage { src: string; alt: string; caption?: string; focalX?: number; focalY?: number; }
export interface MediaColumn extends MediaImage { text?: string; }
export interface Block extends MediaImage { id: string; type: string; text: string; level: number; items: string[]; ordered: boolean; url: string; playbackRate?: number; images: MediaImage[]; columns?: number; additionalMedia?: MediaColumn[]; layout: string; ratio: string; align: string; size: string; aspect: string; language: string; }
export interface Section { id: string; title: string; visible: boolean; blocks: Block[]; }
export const blockTypes: string[];
export const layouts: string[];
export const ratios: string[];
export const icons: string[];
export const categoryIds: string[];
export function safeUrl(value: unknown, options?: { media?: boolean; empty?: boolean }): boolean;
export function youtubeEmbed(value?: string): string | null;
export function escapeHtml(value?: unknown): string;
export function assetUrl(value: string, base?: string): string;
export function imageUrl(value: string | null | undefined, base?: string): string;
export function resolveRedmarkTheme(value?: unknown): { background: string; title: string; text: string; accent: string; border: string };
export function resolveHeroBackground(hero: unknown, base?: string): { type: string; image: string; color: string; imageOpacity?: number; overlayOpacity?: number };
export function spotlightMediaSignature(entry: unknown, project: unknown): string;
export function assertSavedYouTubeSettings(requested: unknown, saved: unknown): void;
export function spotlightPreviewIndex(entries: { id: string }[], activeId?: string, previousIndex?: number): number;
export function createSpotlightIntro(options: { onPhase: (phase: string) => void; onReady: () => void }): { readonly phase: string; start(seconds: number, fadeMs?: number, holdSeconds?: number): void; setVisible(visible: boolean): void; skipCaptions(): void; finish(): void; cancel(): void; dispose(): void };
export function richText(markdown?: string, base?: string): string;
export function renderBlock(block: Block, base?: string): string;
export function setMediaColumns(block: Block, columns: number): void;
export function renderSections(sections: Section[], base?: string): string;
export function newBlock(type: string, id: string): Block;
export function validateSections(sections: unknown): Section[];
export function validateMetadata<T>(metadata: T): T;
export function validateHome<T>(home: T): T;
