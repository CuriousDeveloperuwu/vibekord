import { z } from 'zod';
import { setInvisibility } from '../../helpers/invisibility';
import { protectedProcedure } from '../../utils/trpc';

const setInvisibleRoute = protectedProcedure
  .input(z.object({ isInvisible: z.boolean() }))
  .mutation(async ({ input, ctx }) => {
    await setInvisibility(ctx.userId, input.isInvisible);
  });

export { setInvisibleRoute };
