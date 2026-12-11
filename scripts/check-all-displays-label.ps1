Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$p=Get-Process lumora -ErrorAction SilentlyContinue | Select-Object -First 1
if(-not $p){ Write-Output 'lumora not running'; exit 1 }
$root=[System.Windows.Automation.AutomationElement]::FromHandle($p.MainWindowHandle)
$cond=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty,'All displays')
$hits=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants,$cond)
Write-Output "found elements named exactly 'All displays': $($hits.Count)"
$cond2=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty,'$1All displays')
$hits2=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants,$cond2)
Write-Output "found elements named '$1All displays': $($hits2.Count)"
# also dump button-like names containing displays
$typeCond=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty,[System.Windows.Automation.ControlType]::Button)
$btns=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants,$typeCond)
foreach($b in $btns){ $n=$b.Current.Name; if($n -match 'display'){ Write-Output "button: [$n]" } }
