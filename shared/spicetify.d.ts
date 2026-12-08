// shared/spicetify.d.ts: the Spicetify global, with only what sys/ uses
// (SHAPE-4).

declare namespace Spicetify
{
	namespace Player
	{
		const data:
		{
			item?: { metadata?: { image_xlarge_url?: string } };
		} | undefined;
		function getDuration(): number;
		function getProgress(): number;
		function getVolume(): number;
		function getRepeat(): number;
		function getShuffle(): boolean;
		function setVolume(volume: number): void;
		function seek(ms: number): void;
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
		} | undefined;
	}

	namespace Playbar
	{
		class Button
		{
			constructor(label: string, icon: string,
				on_click: (self: Button) => void, disabled?: boolean,
				active?: boolean);
			active: boolean;
			register(): void;
			deregister(): void;
		}
	}
}
