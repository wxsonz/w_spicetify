// shared/spicetify.d.ts: the Spicetify global, with only what sys/ uses
// (SHAPE-4). tui-hud.ts, not typechecked yet, uses more of it.

declare namespace Spicetify
{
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
