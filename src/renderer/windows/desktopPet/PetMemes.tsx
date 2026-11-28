/**
 * Sticker picker shown from the pet's context menu.
 *
 * The pet normally picks stickers by itself (the model answers with a `[meme:id]`
 * marker), but a manual picker is the only way to reach a specific picture, so the
 * menu offers the same catalog as a grid.
 */
import { useTranslation } from 'react-i18next'

import { MEMES, MEME_URLS } from './petAssets'

export interface PetMemesProps {
  onPick: (id: string) => void
  onClose: () => void
}

const PetMemes: React.FC<PetMemesProps> = ({ onPick, onClose }) => {
  const { t } = useTranslation()
  const available = MEMES.filter((meme) => Boolean(MEME_URLS[meme.id]))

  return (
    <div className="pet-memes" onPointerDown={(event) => event.stopPropagation()}>
      <div className="pet-memes-head">
        <span>{t('pet.memes.title')}</span>
        <button type="button" className="pet-memes-close" aria-label={t('pet.memes.close')} onClick={onClose}>
          ×
        </button>
      </div>
      {available.length === 0 ? (
        <div className="pet-memes-empty">{t('pet.memes.empty')}</div>
      ) : (
        <div className="pet-memes-grid">
          {available.map((meme) => (
            <button
              key={meme.id}
              type="button"
              className="pet-memes-cell"
              title={meme.desc}
              onClick={() => onPick(meme.id)}>
              <img src={MEME_URLS[meme.id]} alt={meme.name} draggable={false} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export default PetMemes
