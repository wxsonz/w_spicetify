// shared/spicetify.d.ts: the Spicetify global, with only what sys/ uses
// (SHAPE-4).

declare namespace Spicetify
{
	namespace Player
	{
		const data:
		{
			item?: { metadata?: { image_xlarge_url?: string } };
			// what plays: an album, a playlist, an artist...
			context?: { uri?: string };
			isPaused?: boolean;
		} | undefined;
		function getDuration(): number;
		function getProgress(): number;
		function getVolume(): number;
		function getRepeat(): number;
		function getShuffle(): boolean;
		function setVolume(volume: number): void;
		function seek(ms: number): void;
		function playUri(uri: string): Promise<void>;
		function togglePlay(): void;
		function addEventListener(type: string, fn: () => void): void;
		function removeEventListener(type: string, fn: () => void): void;
	}

	namespace Platform
	{
		const History:
		{
			location?: { pathname?: string };
			// returns the undo
			listen?: (fn: () => void) => () => void;
			push?: (path: string) => void;
		} | undefined;
		// Spotify's own (undocumented) view of Your Library
		const LibraryAPI:
		{
			getContents: (options: { limit: number; offset: number })
				=> Promise<unknown>;
			getEvents: () =>
			{
				addListener: (type: string, fn: () => void) => unknown;
				removeListener: (type: string, fn: () => void) => unknown;
			};
		} | undefined;
	}
}
