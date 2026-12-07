<script>
// A still of PEMDAS Blaster: robots on the road, two pistols firing at them.
import { onMount } from 'svelte';
import { DRAW } from './pemdas/art';
import { drawSkyline, hash, THEMES } from './pemdas/scenery';

let canvas;

const W = 480;
const H = 270;

onMount(() => {
	const ctx = canvas.getContext('2d');
	const th = THEMES['1'];
	const hz = 120;

	const sky = ctx.createLinearGradient(0, 0, 0, hz);
	sky.addColorStop(0, th.sky[0]);
	sky.addColorStop(1, th.sky[1]);
	ctx.fillStyle = sky;
	ctx.fillRect(0, 0, W, hz + 2);
	ctx.fillStyle = 'rgba(255,255,255,0.6)';
	for (let i = 0; i < 30; i++) ctx.fillRect(hash(i) * W, hash(i + 3) * hz * 0.6, 1.5, 1.5);
	drawSkyline(ctx, th, W, hz + 4, 0.6, 0);
	const ground = ctx.createLinearGradient(0, hz, 0, H);
	ground.addColorStop(0, th.ground[0]);
	ground.addColorStop(1, th.ground[1]);
	ctx.fillStyle = ground;
	ctx.fillRect(0, hz, W, H - hz);
	// road, narrowing to the horizon
	ctx.fillStyle = th.road;
	ctx.beginPath();
	ctx.moveTo(W * 0.42, hz);
	ctx.lineTo(W * 0.58, hz);
	ctx.lineTo(W * 0.95, H);
	ctx.lineTo(W * 0.05, H);
	ctx.fill();

	// robots: [type, x, feet y, scale]
	const robots = [
		['trooper', 205, 160, 0.45],
		['spider', 290, 170, 0.6],
		['brute', 160, 205, 0.7],
		['janitor', 330, 215, 0.75],
	];
	for (const [type, x, y, s] of robots) {
		ctx.save();
		ctx.translate(x, y);
		ctx.scale(s, s);
		DRAW[type](ctx, 0.6);
		ctx.restore();
	}

	// tracers from the two pistols to their targets, with muzzle flashes and hits
	const shots = [
		[150, H + 10, 160, 150],
		[330, H + 10, 330, 170],
	];
	for (const [gx, gy, tx, ty] of shots) {
		const ang = Math.atan2(ty - gy, tx - gx);
		const mx = gx + Math.cos(ang) * 70;
		const my = gy + Math.sin(ang) * 70;
		ctx.strokeStyle = 'rgba(255,230,120,0.9)';
		ctx.lineWidth = 3;
		ctx.beginPath();
		ctx.moveTo(mx, my);
		ctx.lineTo(tx, ty);
		ctx.stroke();
		ctx.fillStyle = '#ffe066';
		ctx.beginPath();
		ctx.arc(mx, my, 9, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = 'rgba(255,160,50,0.85)';
		ctx.beginPath();
		ctx.arc(tx, ty, 11, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = '#fff8';
		ctx.beginPath();
		ctx.arc(tx, ty, 5, 0, Math.PI * 2);
		ctx.fill();
		// pistol
		ctx.save();
		ctx.translate(gx, gy);
		ctx.rotate(ang + Math.PI / 2);
		ctx.fillStyle = '#3b3f46';
		ctx.strokeStyle = '#111318';
		ctx.lineWidth = 2;
		ctx.beginPath();
		ctx.roundRect(-7, -70, 14, 60, 3);
		ctx.fill();
		ctx.stroke();
		ctx.fillStyle = '#e0b48a';
		ctx.beginPath();
		ctx.roundRect(-12, -18, 24, 22, 6);
		ctx.fill();
		ctx.stroke();
		ctx.restore();
	}
});
</script>

<canvas bind:this={canvas} width={W} height={H} aria-label="Robots being shot in PEMDAS Blaster"></canvas>

<style>
	canvas {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}
</style>
