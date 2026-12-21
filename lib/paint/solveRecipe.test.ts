
import { describe, it, expect } from 'vitest';
import { solveRecipe } from './solveRecipe';
import { generatePainterlyMixingSteps } from './mixingWorkflow';

describe('solveRecipe pigment accuracy', () => {
    it('uses a chromatic Core 6 recipe for the Terracotta demo', async () => {
        const recipe = await solveRecipe('#C45C3E');

        expect(recipe.matchQuality).not.toBe('Poor');
        expect(recipe.ingredients).not.toEqual([
            expect.objectContaining({ pigment: expect.objectContaining({ id: 'titanium-white' }), percentage: '100%' }),
        ]);
        expect(recipe.ingredients.some((ingredient) => ['cadmium-red', 'yellow-ochre'].includes(ingredient.pigment.id))).toBe(true);
    });

    it('should use a white-led pile for a light blue color', async () => {
        // Sky Blue hex
        const targetHex = '#87CEEB';
        const recipe = await solveRecipe(targetHex);

        expect(recipe.ingredients.length).toBeGreaterThan(0);
        expect(recipe.steps[0]).toContain('Titanium White');

        // Phthalo Blue should be present but in a small amount (e.g. < 20%)
        const phthaloBlue = recipe.ingredients.find(i => i.pigment.id === 'phthalo-blue');
        expect(phthaloBlue).toBeDefined();
        expect(phthaloBlue!.weight).toBeLessThan(0.2);
    });

    it('should use Yellow Ochre as the base pile for Olive Green, not a phthalo', async () => {
        // Olive Green hex
        const targetHex = '#808000';
        const recipe = await solveRecipe(targetHex);

        expect(recipe.steps[0]).toContain('Yellow Ochre');
        expect(recipe.steps[0].toLowerCase()).not.toContain('phthalo');
    });

    it('should use Ivory Black as a value correction for dark colors, not the starting pile', async () => {
        // Dark Navy
        const targetHex = '#000033';
        const recipe = await solveRecipe(targetHex);

        const hasBlack = recipe.ingredients.some(i => i.pigment.id === 'ivory-black');
        expect(hasBlack).toBe(true);
        expect(recipe.steps[0]).not.toContain('Ivory Black');
        expect(recipe.steps.some(step => step.includes('Ivory Black') && step.includes('lock the value'))).toBe(true);
    });

    it('should NOT ignore green for #57655c', async () => {
        const targetHex = '#57655c';
        const recipe = await solveRecipe(targetHex);

        console.log('Recipe for #57655c:', recipe.ingredients.map(i => `${i.pigment.name}: ${i.percentage}`).join(', '));
        console.log('Error:', recipe.error);

        // Should include green or blue to hit that hue
        const hasHue = recipe.ingredients.some(i =>
            ['phthalo-green', 'phthalo-blue', 'yellow-ochre'].includes(i.pigment.id)
        );
        expect(hasHue).toBe(true);
    });

    it('supports catalog paint IDs without falling back through the legacy palette map', async () => {
        const targetHex = '#87CEEB';
        const recipe = await solveRecipe(targetHex, {
            useCatalog: true,
            paintIds: [
                'winsor-newton/winton/titanium-white',
                'winsor-newton/winton/phthalo-blue',
            ],
        });

        expect(recipe.ingredients.length).toBeGreaterThan(0);
        expect(recipe.ingredients[0].pigment.id).toBe('winsor-newton/winton/titanium-white');
        expect(recipe.ingredients.some((ingredient) => ingredient.pigment.id === 'winsor-newton/winton/phthalo-blue')).toBe(true);
    });

    it('keeps value work ahead of hue work in the generated steps', async () => {
        const recipe = await solveRecipe('#87CEEB');

        const valueStepIdx = recipe.steps.findIndex(step => step.includes('Build the value pile') || step.includes('Lock the value'))
        const hueStepIdx = recipe.steps.findIndex(
            step =>
                step.includes('Mute and balance') ||
                step.includes('Warm the mix') ||
                step.includes('Shift cool') ||
                step.includes('Nudge the hue') ||
                step.includes('strong tinter last')
        )

        expect(valueStepIdx).toBeGreaterThanOrEqual(0);
        expect(hueStepIdx).toBeGreaterThanOrEqual(0);
        expect(valueStepIdx).toBeLessThan(hueStepIdx);
    });

    it('warns when a phthalo enters the mix', async () => {
        const recipe = await solveRecipe('#87CEEB');

        expect(recipe.steps.some(step => step.includes('strong tinter last') && step.includes('Phthalo Blue'))).toBe(true);
        expect(recipe.steps.some(step => step.includes('Tip:') && step.includes('Phthalo Blue'))).toBe(true);
    });

    it('labels trace cadmium red on muted blue as mute, not a warm accent step', () => {
        const steps = generatePainterlyMixingSteps(
            [
                { id: 'titanium-white', name: 'Titanium White', weight: 0.82, isValueAdjuster: true },
                { id: 'phthalo-blue', name: 'Phthalo Blue', weight: 0.12, tintingStrength: 10 },
                { id: 'cadmium-red', name: 'Cadmium Red', weight: 0.06, tintingStrength: 1.5 },
            ],
            { targetLightness: 60, targetHex: '#5A8FB8' }
        )

        expect(steps.some((step) => step.includes('Mute and balance'))).toBe(true)
        expect(steps.some((step) => step.includes('Adjust temperature'))).toBe(false)
    })

    it('prefers a simpler whole-part recipe over a trace pigment when it costs under 1 ΔE', async () => {
        // The unrounded optimum adds ~6% cadmium red (error 0.49); 7 parts white + 1 part blue is 1.06.
        const recipe = await solveRecipe('#5A8FB8')

        expect(recipe.paintable).toBe(true)
        expect(recipe.ingredients.map((i) => [i.pigment.id, i.parts])).toEqual([
            ['titanium-white', 7],
            ['phthalo-blue', 1],
        ])
        expect(recipe.error - recipe.unroundedError!).toBeLessThanOrEqual(1)
    })

    it('gives a longer whole-part ratio with alwaysParts when no short one fits', async () => {
        // No ratio of up to 16 parts is within the rounding budget for this pale cream.
        const percentages = await solveRecipe('#DAC49F')
        expect(percentages.paintable).toBe(false)

        const recipe = await solveRecipe('#DAC49F', { alwaysParts: true })
        expect(recipe.paintable).toBe(true)
        expect(recipe.totalParts).toBeGreaterThan(16)
        expect(recipe.totalParts).toBeLessThanOrEqual(24)
        expect(recipe.ingredients.every((i) => Number.isInteger(i.parts) && i.parts! >= 1)).toBe(true)
        expect(recipe.ingredients.reduce((sum, i) => sum + i.parts!, 0)).toBe(recipe.totalParts)
        expect(recipe.unroundedError00).toBeCloseTo(percentages.error00!, 6)
        // Within the same rounding budget as a short ratio, so it never turns a match into a miss.
        expect(recipe.error - percentages.error).toBeLessThanOrEqual(1)
        expect(recipe.matchQuality).not.toBe('Poor')
    })

    it('changes nothing with alwaysParts when a clean ratio exists', async () => {
        expect(await solveRecipe('#5A8FB8', { alwaysParts: true })).toEqual(await solveRecipe('#5A8FB8'))
    })

    it('stays on the six-color default palette and does not pull in Raw Umber', async () => {
        const recipe = await solveRecipe('#6b4a2f');

        expect(recipe.ingredients.some((ingredient) => ingredient.pigment.id === 'raw-umber')).toBe(false);
    });
});
