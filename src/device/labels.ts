// Reading the name on a machine, which only a phone can do.
import { labels } from '../../modules/labels';

/** The text in a photo that is taken now, or null without one. The photo is deleted before it is read, and nothing leaves the phone. */
export const photographLabel = async () => labels().photographLabel();
