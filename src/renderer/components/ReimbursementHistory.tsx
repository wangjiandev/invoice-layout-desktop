import { useEffect, useId, useRef, useState } from 'react';
import {
  reimbursementStatuses,
  reimbursementStatusLabels,
  type ReimbursementItem,
  type ReimbursementStatus,
  type ReimbursementSummary,
} from '../../shared/types';
import { reimbursementErrorMessage } from '../services/reimbursement-errors';

interface ReimbursementHistoryProps {
  initialId?: string;
  onClose: () => void;
}

interface LoadError {
  message: string;
}

const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });

export function ReimbursementHistory({ initialId, onClose }: ReimbursementHistoryProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [records, setRecords] = useState<ReimbursementSummary[] | LoadError | null>(null);
  const [selectedId, setSelectedId] = useState(initialId);
  const [itemsResult, setItemsResult] = useState<{
    id: string;
    items: ReimbursementItem[] | LoadError;
  }>();
  const [reload, setReload] = useState(0);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [statusError, setStatusError] = useState<{ id: string; message: string }>();

  const selected = Array.isArray(records)
    ? (records.find((record) => record.id === selectedId) ?? records[0])
    : undefined;
  const currentId = selected?.id;
  const details = currentId === itemsResult?.id ? itemsResult?.items : undefined;

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  useEffect(() => {
    let current = true;
    void window.invoiceApp.listReimbursements().then(
      (records) => {
        if (current) setRecords(records);
      },
      (error) => {
        if (current)
          setRecords({ message: reimbursementErrorMessage(error, '无法读取本地报销记录。') });
      },
    );
    return () => {
      current = false;
    };
  }, [reload]);

  useEffect(() => {
    if (!currentId) return;
    let current = true;
    void window.invoiceApp.getReimbursementItems(currentId).then(
      (items) => {
        if (current) setItemsResult({ id: currentId, items });
      },
      (error) => {
        if (current)
          setItemsResult({
            id: currentId,
            items: { message: reimbursementErrorMessage(error, '无法读取票据明细。') },
          });
      },
    );
    return () => {
      current = false;
    };
  }, [currentId, reload]);

  const retry = () => {
    if (!Array.isArray(records)) setRecords(null);
    setItemsResult(undefined);
    setReload((value) => value + 1);
  };

  const updateStatus = async (id: string, status: ReimbursementStatus) => {
    setIsUpdatingStatus(true);
    setStatusError(undefined);
    try {
      await window.invoiceApp.updateReimbursementStatus(id, status);
      setRecords((records) =>
        Array.isArray(records)
          ? records.map((record) => (record.id === id ? { ...record, status } : record))
          : records,
      );
    } catch (error) {
      setStatusError({ id, message: reimbursementErrorMessage(error, '状态更新失败，请重试。') });
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  return (
    <dialog
      className="reimbursement-dialog"
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
    >
      <header className="reimbursement-header">
        <h2 id={titleId}>报销记录</h2>
        <form method="dialog">
          <button type="submit" className="secondary-action">
            关闭
          </button>
        </form>
      </header>

      {records === null && (
        <p className="reimbursement-message" role="status">
          正在读取报销记录…
        </p>
      )}
      {records && !Array.isArray(records) && (
        <div className="reimbursement-message">
          <p role="alert">{records.message}</p>
          <button className="secondary-action" type="button" onClick={retry}>
            重试
          </button>
        </div>
      )}
      {Array.isArray(records) && records.length === 0 && (
        <p className="reimbursement-message">暂无报销记录</p>
      )}

      {Array.isArray(records) && selected && (
        <div className="reimbursement-body">
          <ul className="reimbursement-list" aria-label="已保存的报销">
            {records.map((record) => (
              <li key={record.id}>
                <button
                  type="button"
                  aria-current={record.id === selected.id ? true : undefined}
                  onClick={() => setSelectedId(record.id)}
                >
                  <strong>¥{record.totalAmount}</strong>
                  <span className="reimbursement-status" data-status={record.status}>
                    {reimbursementStatusLabels[record.status]}
                  </span>
                  <span className="reimbursement-list-date">
                    {dateFormat.format(new Date(record.createdAt))} · {record.itemCount} 份
                  </span>
                </button>
              </li>
            ))}
          </ul>

          <section className="reimbursement-detail" aria-label="报销详情">
            <div className="reimbursement-detail-header">
              <div>
                <h3>报销详情</h3>
                <p>{dateFormat.format(new Date(selected.createdAt))}</p>
              </div>
              <label>
                报销状态
                <select
                  value={selected.status}
                  disabled={isUpdatingStatus}
                  onChange={(event) =>
                    void updateStatus(selected.id, event.target.value as ReimbursementStatus)
                  }
                >
                  {reimbursementStatuses.map((status) => (
                    <option key={status} value={status}>
                      {reimbursementStatusLabels[status]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {statusError?.id === selected.id && (
              <p className="reimbursement-error" role="alert">
                {statusError.message}
              </p>
            )}

            <div className="reimbursement-total">
              <span>报销总金额</span>
              <strong>¥{selected.totalAmount}</strong>
              <span>{selected.itemCount} 份票据</span>
            </div>

            {details === undefined && <p role="status">正在读取票据明细…</p>}
            {details && !Array.isArray(details) && (
              <div>
                <p className="reimbursement-error" role="alert">
                  {details.message}
                </p>
                <button type="button" className="secondary-action" onClick={retry}>
                  重试
                </button>
              </div>
            )}
            {Array.isArray(details) && (
              <table className="reimbursement-items" aria-label="票据明细">
                <thead>
                  <tr>
                    <th scope="col">文件 / 页码</th>
                    <th scope="col">分类</th>
                    <th scope="col">排版</th>
                    <th scope="col">金额</th>
                  </tr>
                </thead>
                <tbody>
                  {details.map((item, index) => (
                    <tr key={index}>
                      <td>
                        {item.fileName}
                        {item.pageCount > 1 && (
                          <small>
                            第 {item.pageIndex + 1}/{item.pageCount} 页
                          </small>
                        )}
                      </td>
                      <td>{item.categoryLabel}</td>
                      <td>{item.layoutMode === 'rail_8up' ? '8 联' : '2 联'}</td>
                      <td>¥{item.amount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      )}
    </dialog>
  );
}
