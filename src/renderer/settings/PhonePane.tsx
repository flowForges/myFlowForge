import { ShareSection } from './MobileSection'
import { HostsPane } from './HostsPane'
import type { HostDisplay } from '@shared/remote/hostView'

/**
 * 「多设备」—— 原来的「共享本机」+「远程主机」合成一页(2026-12-22 简化)。
 *
 * 三块,方向写在标题上:
 *  1. 让别的设备连我:连接码 + 设备
 *  2. 我连别的电脑:粘连接码 / 用 SSH 添加
 * ★走局域网还是中转是自动的(先局域网,不通走中转),这里没有让人选路的开关。
 */
export function DevicesPane({ hostChip, onHostChipChange }: { hostChip: HostDisplay; onHostChipChange: (v: HostDisplay) => void }) {
  return (
    <div className="hosts-pane dv-pane">
      <div className="set-group">
        <h4>让别的设备连我</h4>
        <ShareSection />
      </div>
      <div className="set-group">
        <h4>我连别的电脑</h4>
        <HostsPane hostChip={hostChip} onHostChipChange={onHostChipChange} embedded />
      </div>
    </div>
  )
}

/** 旧名字。 */
export const PhonePane = DevicesPane
