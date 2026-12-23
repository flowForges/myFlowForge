import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { NotificationsPane } from './NotificationsPane'
import type { Notifications, NotifyEvents } from '@shared/types'

const notifications: Notifications = { enabled: true, confirm: true, input: true, done: false }
// Q1 拆分后的另一半:「这台机器上哪些事件值得产生通知」。
const notifyEvents: NotifyEvents = { confirm: true, input: true, done: true }
const evProps = { notifyEvents, onNotifyEventsChange: () => {} }

describe('NotificationsPane', () => {
  it('渲染「窗口」关闭行为三选并回写 closeAction', () => {
    const onCloseActionChange = vi.fn()
    render(<NotificationsPane notifications={notifications} onNotificationsChange={() => {}} closeAction="ask" onCloseActionChange={onCloseActionChange} {...evProps} />)
    const ask = screen.getByText('询问')
    expect(ask.className).toContain('on')
    expect(screen.getByText('缩小到 Dock')).toBeTruthy()
    expect(screen.getByText('退出应用')).toBeTruthy()
    fireEvent.click(screen.getByText('缩小到 Dock'))
    expect(onCloseActionChange).toHaveBeenCalledWith('hide')
    fireEvent.click(screen.getByText('退出应用'))
    expect(onCloseActionChange).toHaveBeenCalledWith('quit')
  })
  it('渲染系统通知开关并回写(总开关 + 逐类型)', () => {
    const onNotif = vi.fn()
    render(<NotificationsPane notifications={notifications} onNotificationsChange={onNotif} closeAction="ask" onCloseActionChange={() => {}} {...evProps} />)
    expect(screen.getByText('系统通知')).toBeTruthy()
    expect(screen.getByLabelText('需要确认时')).toBeTruthy()
    expect(screen.getByLabelText('执行完成时')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('执行完成时'))
    expect(onNotif).toHaveBeenCalledWith({ done: true })
  })
  it('总开关关闭时,逐类型开关禁用', () => {
    render(<NotificationsPane notifications={{ enabled: false, confirm: true, input: true, done: false }} onNotificationsChange={() => {}} closeAction="ask" onCloseActionChange={() => {}} {...evProps} />)
    expect((screen.getByLabelText('需要确认时') as HTMLButtonElement).disabled).toBe(true)
  })
  it('closeAction=hide 时高亮「缩小到 Dock」', () => {
    render(<NotificationsPane notifications={notifications} onNotificationsChange={() => {}} closeAction="hide" onCloseActionChange={() => {}} {...evProps} />)
    expect(screen.getByText('缩小到 Dock').className).toContain('on')
    expect(screen.getByText('询问').className).not.toContain('on')
  })

  it('★本机:只有一组开关,改一次同时写这台设备和这台机器', () => {
    const onEv = vi.fn()
    const onNotif = vi.fn()
    render(<NotificationsPane notifications={notifications} onNotificationsChange={onNotif} closeAction="ask" onCloseActionChange={() => {}} notifyEvents={notifyEvents} onNotifyEventsChange={onEv} />)
    expect(screen.queryByLabelText('执行完成时(事件)')).toBeNull()
    fireEvent.click(screen.getByLabelText('执行完成时'))
    expect(onNotif).toHaveBeenCalledWith({ done: !notifications.done })
    expect(onEv).toHaveBeenCalledWith({ done: !notifications.done })
  })
  it('★连着远程主机:多出「<那台> 上哪些事件通知」一组,只写 notifyEvents', () => {
    const onEv = vi.fn()
    const onNotif = vi.fn()
    render(<NotificationsPane notifications={notifications} onNotificationsChange={onNotif} closeAction="ask" onCloseActionChange={() => {}} notifyEvents={notifyEvents} onNotifyEventsChange={onEv} hostLabel="云服务器" />)
    expect(screen.getByText('云服务器 上哪些事件通知')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('执行完成时(事件)'))
    expect(onEv).toHaveBeenCalledWith({ done: !notifyEvents.done })
    expect(onNotif).not.toHaveBeenCalled()
  })
  it('没有说明小字', () => {
    const { container } = render(<NotificationsPane notifications={notifications} onNotificationsChange={() => {}} closeAction="ask" onCloseActionChange={() => {}} {...evProps} />)
    expect(container.querySelectorAll('.set-row .d').length).toBe(0)
  })
})
