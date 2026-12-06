import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, fireEvent, waitFor } from '@testing-library/react'
import { Message } from './Message'
import type { ChatMessage } from '@shared/types'

const msg = (files: { name: string; path: string; size: number }[]): ChatMessage =>
  ({ id: 'm1', who: 'user', text: '看看这个', ts: '2026-12-06T09:00:00Z', files } as ChatMessage)
const imageFile = vi.fn(async () => ({ dataUrl: 'data:image/png;base64,AAA' }))
beforeEach(() => { imageFile.mockClear(); (window as any).forge = { imageFile } })

describe('已发出的消息里的图片附件', () => {
  it('图片带缩略图,点一下开大图;普通文件还是文件 chip', async () => {
    const { container } = render(<Message msg={msg([
      { name: 'img-093655.png', path: '/ws/.forge/attachments/img-093655.png', size: 169_000 },
      { name: 'notes.txt', path: '/ws/notes.txt', size: 120 },
    ])} streaming={false} index={0} />)
    await waitFor(() => expect(container.querySelector('.attach-thumb')).not.toBeNull())
    expect(imageFile).toHaveBeenCalledWith(['/ws/.forge/attachments'], 'img-093655.png')
    const chips = [...container.querySelectorAll('.attach-chip')]
    expect(chips[0].className).toContain('is-image')
    expect(chips[1].className).not.toContain('is-image')
    expect(container.querySelector('.ff-lightbox, [role="dialog"]')).toBeNull()
    fireEvent.click(container.querySelector('.attach-view') as HTMLElement)
    await waitFor(() => expect(document.querySelector('img[alt="img-093655.png"]')).not.toBeNull())
  })

  it('读不到图也不报错,留一个带扩展名的占位格', async () => {
    imageFile.mockRejectedValueOnce(new Error('no'))
    const { container } = render(<Message msg={msg([{ name: 'a.jpg', path: '/ws/a.jpg', size: 10 }])} streaming={false} index={0} />)
    await waitFor(() => expect(imageFile).toHaveBeenCalled())
    expect(container.querySelector('.attach-ph')?.textContent).toBe('JPG')
  })

  it('太大的图不自动读(点开时才读)', async () => {
    const { container } = render(<Message msg={msg([{ name: 'big.png', path: '/ws/big.png', size: 20_000_000 }])} streaming={false} index={0} />)
    expect(imageFile).not.toHaveBeenCalled()
    fireEvent.click(container.querySelector('.attach-view') as HTMLElement)
    await waitFor(() => expect(imageFile).toHaveBeenCalledTimes(1))
  })
})
