// core/colour: read, mix and write CSS colours; a gradient as a two-colour
// dither choice.

export type t_rgba = [number, number, number, number];
export type t_ramp = { kind: "fade" | "rise"; dot: string; bg: string };

// a colour stop as computed style prints it
const STOP = /rgba?\([^)]*\)/g;
// a direction that is not top-to-bottom: `to <not bottom>`, or an angle
const NOT_DOWN = /linear-gradient\((?:in \w+,\s*)?(to (?!bottom)|\d)/;

// the first rgb() / rgba() in a string (or an array, as the shell keeps
// some colours); a string with none reads as opaque black
export function colour_parse(c: string | number[]): t_rgba
{
	if (Array.isArray(c))
		return (c.length > 3 ? c : [...c, 1]) as t_rgba;
	const inner = c.match(/rgba?\(([^)]*)\)/)?.[1] ?? "";
	const p = inner.split(/[\s,/]+/).filter(Boolean).map(Number);
	return [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0, p.length > 3 ? p[3] : 1];
}

// `top` composited over `bottom`
export function colour_over(top: t_rgba, bottom: t_rgba): t_rgba
{
	const a = top[3] + bottom[3] * (1 - top[3]);

	if (a < 1e-3)
		return [0, 0, 0, 0];
	const mix = (i: number): number =>
		(top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a;
	return [mix(0), mix(1), mix(2), a];
}

export function colour_css(c: t_rgba): string
{
	const [r, g, b, a] = c;
	return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},`
		+ `${+a.toFixed(3)})`;
}

// the text of the first linear-gradient(...), parentheses balanced
export function colour_first_gradient(text: string): string
{
	const i = text.indexOf("linear-gradient(");
	let depth = 0;

	if (i < 0)
		return "";
	for (let j = i + 15; j < text.length; j++)
	{
		if (text[j] === "(")
			depth++;
		else if (text[j] === ")" && --depth === 0)
			return text.slice(i, j + 1);
	}
	return "";
}

// the first and last stop of a top-to-bottom gradient with two stops or more
export function colour_gradient_ends(gradient: string)
	: [t_rgba, t_rgba] | null
{
	const stops = gradient.match(STOP) ?? [];
	const is_down = !NOT_DOWN.test(gradient) || /180deg/.test(gradient);

	if (stops.length < 2 || !is_down)
		return null;
	// two stops or more, checked above
	const first = stops[0] as string;
	const last = stops[stops.length - 1] as string;
	return [colour_parse(first), colour_parse(last)];
}

// the gradient's two ends over the fill: dots of one on the other (fade: top
// dots on the bottom colour; rise: bottom dots on the top colour)
export function colour_ramp(c0: t_rgba, c1: t_rgba, base: t_rgba): t_ramp
{
	const top = colour_over(c0, base);
	const bot = colour_over(c1, base);

	if (top[3] >= bot[3])
		return { kind: "fade", dot: colour_css(top), bg: colour_css(bot) };
	return { kind: "rise", dot: colour_css(bot), bg: colour_css(top) };
}
