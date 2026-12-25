import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { FlatCard, SettingsCard, SettingsScaffold, SliderRow, Switch } from './shared'

afterEach(cleanup)

it('keeps the backup navigation ordinary while native GlassTopAppBar navigation opts in', () => {
  const {rerender}=render(<SettingsScaffold title="备份" onBack={()=>{}} glassNavigation={false}>备份内容</SettingsScaffold>)
  expect(screen.getByRole('button').hasAttribute('data-glass-role')).toBe(false)
  rerender(<SettingsScaffold title="通用" onBack={()=>{}}>设置内容</SettingsScaffold>)
  expect(screen.getByRole('button').dataset.glassRole).toBe('regular')
})

describe('SettingsCard interaction parity', () => {
  it('toggles once from its title or unhandled static content', () => {
    const onToggle = vi.fn()
    render(
      <SettingsCard title="Display options" expanded onToggle={onToggle}>
        <span>Static details</span>
      </SettingsCard>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Display options' }))
    expect(onToggle).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByText('Static details'))
    expect(onToggle).toHaveBeenCalledTimes(2)
  })

  it('does not toggle for nested switch, radio, button, or input interactions', () => {
    const onToggle = vi.fn()
    const onRadio = vi.fn()
    const onButton = vi.fn()
    const onInput = vi.fn()
    render(
      <SettingsCard title="Controls" expanded onToggle={onToggle}>
        <Switch checked={false} onChange={() => {}} />
        <div role="radio" aria-checked="false" onClick={onRadio}>Radio option</div>
        <button type="button" onClick={onButton}>Nested action</button>
        <input aria-label="Nested input" onClick={onInput} />
      </SettingsCard>,
    )

    fireEvent.click(screen.getByRole('switch'))
    fireEvent.click(screen.getByRole('radio'))
    fireEvent.click(screen.getByRole('button', { name: 'Nested action' }))
    fireEvent.click(screen.getByLabelText('Nested input'))

    expect(onToggle).not.toHaveBeenCalled()
    expect(onRadio).toHaveBeenCalledTimes(1)
    expect(onButton).toHaveBeenCalledTimes(1)
    expect(onInput).toHaveBeenCalledTimes(1)
  })

  it.each(['Enter', ' '])('supports %s keyboard activation without a second parent toggle', (key) => {
    const onToggle = vi.fn()
    render(<SettingsCard title="Keyboard options" expanded={false} onToggle={onToggle}><span>Detail</span></SettingsCard>)
    const title = screen.getByText('Keyboard options').parentElement as HTMLElement
    fireEvent.keyDown(title, { key })
    expect(onToggle).toHaveBeenCalledTimes(1)
  })
})

describe('SliderRow commit semantics', () => {
  it('updates its draft while dragging and persists only on pointer release', () => {
    const onChange = vi.fn()
    const onCommit = vi.fn()
    render(
      <SliderRow
        label="Scale"
        value={50}
        min={0}
        max={100}
        step={5}
        formatValue={(value) => `${value}%`}
        onChange={onChange}
        onCommit={onCommit}
      />,
    )
    const slider = screen.getByRole('slider', { name: 'Scale' }) as HTMLInputElement

    fireEvent.change(slider, { target: { value: '75' } })
    expect(onChange).toHaveBeenCalledWith(75)
    expect(onCommit).not.toHaveBeenCalled()
    expect(screen.getByText((text) => text.replace(/\s+/g, ' ').trim() === 'Scale 75%')).toBeTruthy()

    fireEvent.pointerUp(slider)
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit).toHaveBeenCalledWith(75)
  })

  it('commits keyboard adjustments on key release', () => {
    const onCommit = vi.fn()
    render(<SliderRow label="Scale" value={50} min={0} max={100} step={5} onCommit={onCommit} />)
    const slider = screen.getByRole('slider', { name: 'Scale' }) as HTMLInputElement
    fireEvent.change(slider, { target: { value: '55' } })
    fireEvent.keyUp(slider, { key: 'ArrowRight' })
    expect(onCommit).toHaveBeenCalledWith(55)
  })
})

it('设置卡内顺序是标题、说明、控件, 切换栏独占一行', () => {
  render(<FlatCard title="默认视图" subtitle="启动时显示" options={['周视图', '网格']} selectedKey={0} onSelect={() => {}} />)
  const title = screen.getByText('默认视图')
  const subtitle = screen.getByText('启动时显示')
  const control = screen.getByRole('button', { name: '周视图' }).parentElement as HTMLElement
  expect(title.compareDocumentPosition(subtitle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(subtitle.compareDocumentPosition(control) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  const card = control.parentElement as HTMLElement
  expect(card.style.flexDirection).toBe('column')
  expect(card.style.gap).toBe('12px')
  expect(control.style.width).toBe('100%')
  expect(title.parentElement?.style.gap).toBe('4px')
  expect(title.classList.contains('m3-body-medium')).toBe(true)
  expect(subtitle.classList.contains('m3-body-small')).toBe(true)
})
